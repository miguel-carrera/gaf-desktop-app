import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { query, type Options, type Query, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { readText } from '../base/files';
import type {
  DefinitionChange,
  PermissionRequest,
  PlanLimit,
  SessionDetail,
  SessionEntry,
  SessionSummary,
  SessionTask,
  ToolState,
  Workspace,
} from '../ipc/index';
import {
  canChangeFiles,
  changesProduction,
  describeRequest,
  isInside,
  isTaskDocument,
  placeWarning,
  summarizeTool,
  type WorkspaceFolders,
} from './describe-tool';
import {
  canLockProduction,
  changedFiles,
  readProduction,
  realPath,
  spawnLocked,
} from './production-lock';

const DRAFT_NOTICE_MS = 150;
/** How long Claude Code gets to stop by itself before it is forced to end. */
const STOP_GRACE_MS = 5000;
const MAX_TITLE = 80;
/** Next to the sessions: the definitions that the user approved. */
const DEFINITIONS_FILE = 'definitions.json';

const sessionSchema = z.object({
  id: z.uuid(),
  /** Claude Code's own ID, which continues the conversation. Absent until it has started. */
  claudeId: z.string().optional(),
  brainPath: z.string(),
  libraryPath: z.string(),
  task: z.object({ id: z.string(), name: z.string() }).optional(),
  title: z.string(),
  status: z.enum(['working', 'waiting', 'idle', 'stopped', 'failed']),
  startedAt: z.string(),
  updatedAt: z.string(),
  tokens: z.number().default(0),
  entries: z.array(
    z.union([
      z.object({ kind: z.enum(['user', 'claude', 'error']), text: z.string() }),
      z.object({
        kind: z.literal('tool'),
        id: z.string(),
        name: z.string(),
        summary: z.string(),
        state: z.enum(['running', 'done', 'failed', 'denied']),
      }),
    ]),
  ),
});

type StoredSession = z.infer<typeof sessionSchema>;

const windowSchema = z.object({ utilization: z.number(), resetsAt: z.number().optional() });
/** Not in the SDK's types, so its absence is not an error. */
const limitsSchema = z.object({
  unifiedWindows: z.object({
    five_hour: windowSchema.optional(),
    seven_day: windowSchema.optional(),
  }),
});

const ERROR_HELP: Partial<Record<string, string>> = {
  authentication_failed: 'Claude Code isn’t signed in, or the sign-in no longer works.',
  rate_limit: 'You’ve reached a usage limit. You can continue this session later.',
  billing_error: 'There is a problem with the payment for your account.',
  overloaded: 'Claude is busy right now. Try again in a few minutes.',
};

interface PendingRequest {
  request: PermissionRequest;
  answer: (allow: boolean) => void;
}

/** One message from the user, and everything that Claude does until it has answered. */
interface Turn {
  query: Query;
  abort: AbortController;
  /** The workspace's folders, also as Claude Code sees them if they are symbolic links. */
  folders: WorkspaceFolders;
  /** The production files before this turn, if the system can't protect them. */
  production: Map<string, string> | undefined;
  draft: string;
  requests: Map<string, PendingRequest>;
  denied: Set<string>;
  stoppedByUser: boolean;
  hasError: boolean;
  finished: Promise<void>;
  notice?: NodeJS.Timeout | undefined;
}

export interface SessionManagerOptions {
  /** The folder with the GAF skills, as a Claude Code plugin. */
  pluginPath: string;
  /** A session changed. Called at most a few times per second while Claude is writing. */
  onChange?: (session: SessionSummary) => void;
  /** Whether the system keeps Claude from writing to Production. Tests can turn it off. */
  lockProduction?: boolean;
  /** Stands in for Claude Code in tests. */
  startQuery?: typeof query;
}

export interface TaskContext extends SessionTask {
  status: string;
}

export interface TurnOptions {
  claudePath: string;
  env: NodeJS.ProcessEnv;
  /** The session's task as it is now. */
  task?: TaskContext | undefined;
}

/** Tells Claude where things are, so that it doesn't have to search. */
function workspaceNotes({ brainPath, libraryPath, task }: StoredSession): string {
  return [
    'You are working in a workspace of the Gitarius Automation Framework (GAF), from GAF Console.',
    `- Automations: ${libraryPath}, with Test/<task-id>, Production/<task-id>, and shared/. This is the current folder.`,
    `- Core knowledge (gaf-core-knowledge): ${brainPath}. The task catalog is task-registry/task-catalog.yaml.`,
    'Use the "gaf" skills for GAF work, starting with gaf-workflow-orchestrator.',
    'Only develop in Test. Production code is locked: it only changes when the user deploys a task. If a task has no copy in Test, tell the user and stop.',
    'Never approve, validate, deploy, or deprecate a task, and never publish a library: the user does that in GAF Console.',
    'To ask the user something, end your turn with the question.',
    ...(task
      ? [
          `This session is about one task: ${task.name} (${task.id}), in Test/${task.id}. Only change files of this task.`,
          'First read its definition and code. If it is unclear or incomplete what the task should do, ask before you build.',
          'If what the task should do changes, update task-definition.md first and nothing else, then end your turn with a short summary. Edit it with the Edit or Write tool, not with a command. The user approves the new definition with a button in GAF Console. Until then, other changes are refused.',
        ]
      : []),
  ].join('\n');
}

const STATUS_NOTES: Record<string, string> = {
  DRAFT: 'Phase 1: complete the task documents. Do not build the automation yet.',
  APPROVED:
    'The definition is approved. The user must select "Start development" on the task before you build.',
  IN_DEVELOPMENT: 'Phase 2 and 3: build, test, and check the task in Test.',
  VALIDATED: 'The task is ready to deploy. If you change its code, it must be validated again.',
  ACTIVE: 'The task is in production. Only change its copy in Test.',
  DEPRECATED: 'The task is retired. Do not change it.',
};

/** Sent with each message, because the status can change between messages. */
function withStatus(message: string, { status }: TaskContext): string {
  const note = `Task status now: ${status}. ${STATUS_NOTES[status] ?? ''}`.trim();
  return `${message}\n\n<gaf-console>${note}</gaf-console>`;
}

/** The scripts change the status in the definition, which isn't a change of what the task does. */
const withoutStatus = (definition: string): string =>
  definition.replace(/^(-\s*\*\*STATUS\*\*:|STATUS:).*$/m, '').replaceAll('\r\n', '\n');

const definitionKey = (libraryPath: string, taskId: string) =>
  JSON.stringify([libraryPath, taskId]);

function readDefinition(libraryPath: string, taskId: string): Promise<string> {
  const file = path.join(libraryPath, 'Test', taskId, 'task-definition.md');
  return readText(file).then((text) => text ?? '');
}

function toSummary(session: StoredSession): SessionSummary {
  const { id, task, title, status, startedAt, updatedAt } = session;
  return { id, ...(task && { task }), title, status, startedAt, updatedAt };
}

/**
 * Holds conversations with the user's own Claude Code. Each message starts Claude Code, and the
 * next one resumes the same conversation, so nothing keeps running in between.
 */
export class SessionManager {
  readonly #sessions = new Map<string, StoredSession>();
  readonly #turns = new Map<string, Turn>();
  readonly #startQuery: typeof query;
  readonly #isLocked: boolean;
  #limits: PlanLimit[] = [];
  /** The approved definition of each task that Claude has worked on after Phase 1. */
  #definitions: Record<string, string> = {};
  #lastSave: Promise<void> = Promise.resolve();

  private constructor(
    private readonly folder: string,
    private readonly options: SessionManagerOptions,
  ) {
    this.#startQuery = options.startQuery ?? query;
    this.#isLocked = options.lockProduction ?? canLockProduction();
  }

  static async open(folder: string, options: SessionManagerOptions): Promise<SessionManager> {
    const manager = new SessionManager(folder, options);
    await mkdir(folder, { recursive: true });
    try {
      const content = await readText(path.join(folder, DEFINITIONS_FILE));
      if (content) {
        manager.#definitions = z.record(z.string(), z.string()).parse(JSON.parse(content));
      }
    } catch (error) {
      console.error('Reading the approved definitions failed:', error);
    }
    const files = (await readdir(folder)).filter(
      (name) => name.endsWith('.json') && name !== DEFINITIONS_FILE,
    );
    await Promise.all(
      files.map(async (name) => {
        try {
          const content = await readFile(path.join(folder, name), 'utf8');
          const session = sessionSchema.parse(JSON.parse(content));
          // The app closed while Claude was working.
          if (session.status === 'working' || session.status === 'waiting') {
            endTools(session);
            session.status = 'stopped';
          }
          manager.#sessions.set(session.id, session);
        } catch (error) {
          // One damaged file must not hide the other sessions.
          console.error(`Reading the session ${name} failed:`, error);
        }
      }),
    );
    return manager;
  }

  get limits(): PlanLimit[] {
    return this.#limits;
  }

  /** Sessions in which Claude is working or waiting for an answer. */
  get active(): SessionSummary[] {
    return [...this.#turns.keys()].map((id) => toSummary(this.#find(id)));
  }

  /** The sessions of one workspace, newest first. */
  list({ brainPath, libraryPath }: Omit<Workspace, 'id' | 'name'>): SessionSummary[] {
    return [...this.#sessions.values()]
      .filter((other) => other.brainPath === brainPath && other.libraryPath === libraryPath)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(toSummary);
  }

  get(id: string): SessionDetail {
    const session = this.#find(id);
    const turn = this.#turns.get(id);
    return {
      ...toSummary(session),
      entries: session.entries,
      tokens: session.tokens,
      draft: turn?.draft ?? '',
      requests: [...(turn?.requests.values() ?? [])].map(({ request }) => request),
    };
  }

  /** What changed in a task's definition since the user approved it, if anything. */
  async definitionChange(libraryPath: string, taskId: string): Promise<DefinitionChange | null> {
    const before = this.#definitions[definitionKey(libraryPath, taskId)];
    if (before === undefined) return null;
    const after = await readDefinition(libraryPath, taskId);
    return withoutStatus(after) === withoutStatus(before) ? null : { before, after };
  }

  async sessionDefinitionChange(id: string): Promise<DefinitionChange | null> {
    const { libraryPath, task } = this.#find(id);
    return task ? this.definitionChange(libraryPath, task.id) : null;
  }

  /** Approves exactly the text that the user has read, and lets Claude continue. */
  async approveDefinition(id: string, definition: string, options: TurnOptions): Promise<void> {
    const session = this.#find(id);
    const { libraryPath, task } = session;
    if (!task) throw new Error('This session isn’t about a task.');
    if ((await readDefinition(libraryPath, task.id)) !== definition) {
      throw new Error('The definition changed in the meantime. Read it again before you approve.');
    }
    this.#checkFree(session);
    this.#setDefinition(definitionKey(libraryPath, task.id), definition);
    await this.send(id, 'I approve the new definition. Continue.', options);
  }

  /** Throws if a task can't take its next lifecycle step because of a session. */
  async checkAdvance(libraryPath: string, taskId: string): Promise<void> {
    const isWorking = [...this.#turns.keys()].some((id) => {
      const other = this.#find(id);
      return other.libraryPath === libraryPath && (!other.task || other.task.id === taskId);
    });
    if (isWorking) throw new Error('Claude is working. Wait until it finishes, or stop it first.');
    if (await this.definitionChange(libraryPath, taskId)) {
      throw new Error(
        'The task’s definition changed. Approve it first, in a session of this task.',
      );
    }
  }

  async start(
    { brainPath, libraryPath }: Omit<Workspace, 'id' | 'name'>,
    message: string,
    options: TurnOptions,
  ): Promise<string> {
    const now = new Date().toISOString();
    const session: StoredSession = {
      id: randomUUID(),
      brainPath,
      libraryPath,
      ...(options.task && { task: { id: options.task.id, name: options.task.name } }),
      title: message.trim().split('\n')[0]?.slice(0, MAX_TITLE) ?? '',
      status: 'idle',
      startedAt: now,
      updatedAt: now,
      tokens: 0,
      entries: [],
    };
    await this.#prepareDefinition(session, options.task);
    this.#runTurn(session, message, options, await this.#readProduction(session));
    return session.id;
  }

  async send(id: string, message: string, options: TurnOptions): Promise<void> {
    const session = this.#find(id);
    await this.#prepareDefinition(session, options.task);
    this.#runTurn(session, message, options, await this.#readProduction(session));
  }

  /** The task that a session is about, so that the caller can look up its current status. */
  taskOf(id: string): SessionTask | undefined {
    return this.#find(id).task;
  }

  answer(id: string, requestId: string, allow: boolean): void {
    const pending = this.#turns.get(id)?.requests.get(requestId);
    if (!pending) throw new Error('Claude is no longer waiting for this answer.');
    pending.answer(allow);
  }

  async stop(id: string): Promise<void> {
    const turn = this.#turns.get(id);
    if (!turn) return;
    turn.stoppedByUser = true;
    const force = setTimeout(() => turn.abort.abort(), STOP_GRACE_MS);
    // Fails if Claude Code is already ending, which is what we want anyway.
    turn.query.interrupt().catch(() => turn.abort.abort());
    for (const { answer } of turn.requests.values()) answer(false);
    await turn.finished;
    clearTimeout(force);
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.#turns.keys()].map((id) => this.stop(id)));
    await this.#lastSave;
  }

  #find(id: string): StoredSession {
    const session = this.#sessions.get(id);
    if (!session) throw new Error('Session not found.');
    return session;
  }

  /** The production files before a turn, or nothing if the system already protects them. */
  async #readProduction({ libraryPath }: StoredSession): Promise<Map<string, string> | undefined> {
    return this.#isLocked ? undefined : readProduction(libraryPath);
  }

  /** Remembers the definition as it was before Claude could change it. */
  async #prepareDefinition(
    { libraryPath }: StoredSession,
    task: TaskContext | undefined,
  ): Promise<void> {
    if (!task) return;
    const key = definitionKey(libraryPath, task.id);
    // While the task is a draft, the user approves its definition with the lifecycle button.
    if (task.status === 'DRAFT') this.#setDefinition(key, undefined);
    else if (this.#definitions[key] === undefined) {
      this.#setDefinition(key, await readDefinition(libraryPath, task.id));
    }
  }

  #setDefinition(key: string, definition: string | undefined): void {
    if (this.#definitions[key] === definition) return;
    if (definition === undefined) delete this.#definitions[key];
    else this.#definitions[key] = definition;
    this.#save(DEFINITIONS_FILE, JSON.stringify(this.#definitions));
  }

  #checkFree({ brainPath, libraryPath }: StoredSession): void {
    // Two sessions changing the same files would undo each other's work.
    const isBusy = [...this.#turns.keys()].some((id) => {
      const other = this.#find(id);
      return other.brainPath === brainPath || other.libraryPath === libraryPath;
    });
    if (isBusy) {
      throw new Error('Claude is already working in this workspace. Wait, or stop that session.');
    }
  }

  #runTurn(
    session: StoredSession,
    message: string,
    { claudePath, env, task }: TurnOptions,
    production: Map<string, string> | undefined,
  ): void {
    const prompt = message.trim();
    if (!prompt) throw new Error('Write a message first.');
    this.#checkFree(session);
    const { brainPath, libraryPath } = session;

    const abort = new AbortController();
    const options: Options = {
      cwd: libraryPath,
      additionalDirectories: [brainPath],
      env,
      abortController: abort,
      pathToClaudeCodeExecutable: claudePath,
      ...(this.#isLocked && { spawnClaudeCodeProcess: spawnLocked(libraryPath) }),
      plugins: [{ type: 'local', path: this.options.pluginPath }],
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        append: workspaceNotes(session),
      },
      // The user's own rules, hooks, and servers could allow things without asking here.
      settingSources: [],
      strictMcpConfig: true,
      permissionMode: 'default',
      canUseTool: (tool, input, context) => this.#ask(session, turn, tool, input, context),
      // Claude asks in its answer instead, and the user replies.
      disallowedTools: ['AskUserQuestion'],
      includePartialMessages: true,
      ...(session.claudeId && { resume: session.claudeId }),
    };
    const turn: Turn = {
      query: this.#startQuery({ prompt: task ? withStatus(prompt, task) : prompt, options }),
      abort,
      production,
      folders: {
        brain: [brainPath, realPath(brainPath)],
        library: [libraryPath, realPath(libraryPath)],
      },
      draft: '',
      requests: new Map(),
      denied: new Set(),
      stoppedByUser: false,
      hasError: false,
      finished: Promise.resolve(),
    };

    this.#sessions.set(session.id, session);
    this.#turns.set(session.id, turn);
    session.entries.push({ kind: 'user', text: prompt });
    session.status = 'working';
    this.#changed(session);
    turn.finished = this.#follow(session, turn);
  }

  async #follow(session: StoredSession, turn: Turn): Promise<void> {
    try {
      for await (const message of turn.query) this.#receive(session, turn, message);
    } catch (error) {
      // Claude Code also ends this way after it reported a problem, or was stopped.
      if (!turn.stoppedByUser && !turn.hasError) {
        this.#fail(session, turn, error instanceof Error ? error.message : String(error));
      }
    }
    clearTimeout(turn.notice);
    if (turn.draft) session.entries.push({ kind: 'claude', text: turn.draft });
    endTools(session);
    if (turn.production) {
      const changed = changedFiles(turn.production, await readProduction(session.libraryPath));
      if (changed.length > 0) {
        const files = changed.slice(0, 10).join('\n');
        this.#fail(
          session,
          turn,
          `Production files changed while Claude was working. Check them before anyone runs these tasks:\n${files}`,
        );
      }
    }
    this.#turns.delete(session.id);
    session.status = turn.stoppedByUser ? 'stopped' : turn.hasError ? 'failed' : 'idle';
    this.#changed(session);
  }

  #receive(session: StoredSession, turn: Turn, message: SDKMessage): void {
    switch (message.type) {
      case 'system':
        if (message.subtype === 'init') session.claudeId = message.session_id;
        return;

      case 'stream_event': {
        const { event } = message;
        // Helpers that Claude starts write for Claude, not for the user.
        if (message.parent_tool_use_id) return;
        if (event.type !== 'content_block_delta' || event.delta.type !== 'text_delta') return;
        turn.draft += event.delta.text;
        turn.notice ??= setTimeout(() => {
          turn.notice = undefined;
          this.options.onChange?.(toSummary(session));
        }, DRAFT_NOTICE_MS);
        return;
      }

      case 'assistant': {
        if (message.parent_tool_use_id) return;
        for (const block of message.message.content) {
          if (block.type === 'text' && block.text.trim()) {
            turn.draft = '';
            if (message.error) {
              const help = ERROR_HELP[message.error];
              this.#fail(session, turn, help ? `${help}\n${block.text}` : block.text);
            } else {
              session.entries.push({ kind: 'claude', text: block.text });
            }
          } else if (block.type === 'tool_use') {
            const { id, name } = block;
            const folders = [...turn.folders.brain, ...turn.folders.library];
            const summary = summarizeTool(name, block.input as Record<string, unknown>, folders);
            session.entries.push({ kind: 'tool', id, name, summary, state: 'running' });
          }
        }
        this.#changed(session);
        return;
      }

      case 'user': {
        const { content } = message.message;
        if (message.parent_tool_use_id || typeof content === 'string') return;
        for (const block of content) {
          if (block.type !== 'tool_result') continue;
          const state: ToolState = turn.denied.has(block.tool_use_id)
            ? 'denied'
            : block.is_error
              ? 'failed'
              : 'done';
          for (const entry of session.entries) {
            if (entry.kind === 'tool' && entry.id === block.tool_use_id) entry.state = state;
          }
        }
        this.#changed(session);
        return;
      }

      case 'rate_limit_event': {
        const parsed = limitsSchema.safeParse(message.rate_limit_info);
        if (!parsed.success) return;
        const { five_hour, seven_day } = parsed.data.unifiedWindows;
        const toLimit = (
          period: PlanLimit['period'],
          window: z.infer<typeof windowSchema> | undefined,
        ): PlanLimit[] =>
          window
            ? [
                {
                  period,
                  usedPercent: Math.round(window.utilization * 100),
                  ...(window.resetsAt && {
                    resetsAt: new Date(window.resetsAt * 1000).toISOString(),
                  }),
                },
              ]
            : [];
        this.#limits = [...toLimit('five-hour', five_hour), ...toLimit('seven-day', seven_day)];
        return;
      }

      case 'result': {
        const { usage } = message;
        session.tokens +=
          usage.input_tokens +
          usage.cache_creation_input_tokens +
          usage.cache_read_input_tokens +
          usage.output_tokens;
        // A failed turn can still have the subtype "success".
        if (message.is_error && !turn.hasError && !turn.stoppedByUser) {
          const text = message.subtype === 'success' ? message.result : message.errors.join('\n');
          this.#fail(session, turn, text || 'Claude Code stopped without saying why.');
        }
      }
    }
  }

  /** Asks the user, unless the change is never allowed, or must wait until they approve the task's definition. */
  async #ask(
    session: StoredSession,
    turn: Turn,
    tool: string,
    input: Record<string, unknown>,
    context: Parameters<NonNullable<Options['canUseTool']>>[2],
  ): ReturnType<NonNullable<Options['canUseTool']>> {
    const { task, libraryPath } = session;
    if (changesProduction(tool, input, context.blockedPath, turn.folders, this.#isLocked)) {
      turn.denied.add(context.toolUseID);
      return {
        behavior: 'deny',
        message:
          'Production code can’t be changed here, and the user can’t allow it. Make the change in ' +
          'Test, and the user deploys it later.' +
          (this.#isLocked
            ? ''
            : ' Commands that name the Production folder are refused too: use the Read, Edit, or Write tool.'),
      };
    }
    const mustWait = async () =>
      task !== undefined &&
      canChangeFiles(tool) &&
      !isTaskDocument(tool, input, task.id, turn.folders) &&
      (await this.definitionChange(libraryPath, task.id)) !== null;
    const refusal = {
      behavior: 'deny',
      message:
        'The task’s definition changed, and the user hasn’t approved it yet. ' +
        'Ask the user to approve it with the button below your answer, and end your turn. ' +
        'If the user asked you to correct the task’s documents, use the Edit tool.',
    } as const;

    if (await mustWait()) {
      turn.denied.add(context.toolUseID);
      return refusal;
    }
    const answer = await this.#askUser(session, turn, tool, input, context);
    // The definition may have changed while the question was open.
    if (answer?.behavior === 'allow' && (await mustWait())) {
      turn.denied.add(context.toolUseID);
      return refusal;
    }
    return answer;
  }

  #askUser(
    session: StoredSession,
    turn: Turn,
    tool: string,
    input: Record<string, unknown>,
    context: Parameters<NonNullable<Options['canUseTool']>>[2],
  ): ReturnType<NonNullable<Options['canUseTool']>> {
    return new Promise((resolve) => {
      const { requestId: id, toolUseID, signal, blockedPath } = context;
      const answer = (allow: boolean) => {
        if (!turn.requests.delete(id)) return;
        signal.removeEventListener('abort', cancel);
        if (!allow) turn.denied.add(toolUseID);
        session.status = turn.requests.size > 0 ? 'waiting' : 'working';
        this.#changed(session);
        resolve(
          allow
            ? { behavior: 'allow', updatedInput: input }
            : {
                behavior: 'deny',
                message: 'The user didn’t allow this. Continue without it, or ask what to do.',
                interrupt: turn.stoppedByUser,
              },
        );
      };
      const cancel = () => answer(false);
      // Claude Code also reports paths inside the workspace, for any command that writes.
      const isOutside =
        blockedPath !== undefined &&
        !isInside(blockedPath, [...turn.folders.brain, ...turn.folders.library]);
      const reason = [
        context.decisionReason ?? (isOutside && `Outside the workspace: ${blockedPath}`),
        placeWarning(tool, input, blockedPath, turn.folders, session.task?.id),
      ]
        .filter(Boolean)
        .join('\n');
      turn.requests.set(id, { request: describeRequest(id, tool, input, reason), answer });
      if (signal.aborted || turn.stoppedByUser) return cancel();
      signal.addEventListener('abort', cancel, { once: true });
      session.status = 'waiting';
      this.#changed(session);
    });
  }

  #fail(session: StoredSession, turn: Turn, text: string): void {
    turn.hasError = true;
    session.entries.push({ kind: 'error', text });
  }

  #changed(session: StoredSession): void {
    session.updatedAt = new Date().toISOString();
    this.#save(`${session.id}.json`, JSON.stringify(session));
    this.options.onChange?.(toSummary(session));
  }

  /** Replaces a file in one step, so it is never half-written. */
  #save(name: string, content: string): void {
    const file = path.join(this.folder, name);
    this.#lastSave = this.#lastSave
      .then(async () => {
        await writeFile(`${file}.tmp`, content);
        await rename(`${file}.tmp`, file);
      })
      .catch((error: unknown) => console.error('Saving the session failed:', error));
  }
}

/** Tools that never reported a result didn't finish. */
function endTools(session: { entries: SessionEntry[] }): void {
  for (const entry of session.entries) {
    if (entry.kind === 'tool' && entry.state === 'running') entry.state = 'failed';
  }
}
