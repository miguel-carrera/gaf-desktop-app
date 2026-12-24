import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { CATALOG_FILE, parseCatalog } from '../base/catalog';
import { withoutStatus } from '../base/definition';
import type { DataPaths } from '../base/task-data';
import { readText } from '../base/files';
import { connectClaude } from '../claude/claude-connector';
import type {
  DefinitionChange,
  PermissionRequest,
  PlanLimit,
  SessionDetail,
  SessionEntry,
  SessionSummary,
  SessionTask,
  Workspace,
} from '../ipc/index';
import {
  CONSOLE_SERVER,
  type AgentEvent,
  type AgentRun,
  type Answer,
  type Connector,
  type ToolCall,
} from './connector';
import {
  createConsoleTools,
  readToolCall,
  type ChangePreview,
  type ChangeSource,
  type TaskActions,
  type TaskChange,
} from './console-tools';
import {
  canChangeFiles,
  changesCatalog,
  changesProduction,
  describeRequest,
  isCommand,
  isTaskDocument,
  outsidePaths,
  placeWarning,
  runsFrameworkScript,
  summarizeTool,
  usesClientConfig,
  type WorkspaceFolders,
} from './describe-tool';
import {
  canConfine,
  changedFiles,
  confinedCommand,
  type Confinement,
  isReachable,
  readProduction,
  realPath,
} from './confinement';

const DRAFT_NOTICE_MS = 150;
/** How long the AI gets to stop by itself before it is forced to end. */
const STOP_GRACE_MS = 5000;
const MAX_TITLE = 80;
/** Next to the sessions: the definitions that the user approved. */
const DEFINITIONS_FILE = 'definitions.json';
/** Where the shared clients keep the user's keys. */
const CLIENT_CONFIGS = 'shared/clients/**/config.json';

const sessionSchema = z.object({
  id: z.uuid(),
  /** The AI's own ID, which continues the conversation. Absent until it has started. */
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

interface PendingRequest {
  request: PermissionRequest;
  answer: (allow: boolean) => void;
}

/** One message from the user, and everything that Claude does until it has answered. */
interface Turn {
  limits: Confinement;
  run: AgentRun;
  /** The workspace's folders, also as the AI sees them if they are symbolic links. */
  folders: WorkspaceFolders;
  /** The production files before this turn, if the system can't protect them. */
  production: Map<string, string> | undefined;
  draft: string;
  requests: Map<string, PendingRequest>;
  denied: Set<string>;
  /** Changes of the task that the user allowed, as they were described, until they are made. */
  allowedChanges: Map<string, string>;
  /** The task's status when the turn started. The catalog knows if it changed since. */
  status: string | undefined;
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
  /** Whether the system keeps Claude inside the workspace. Tests can turn it off. */
  confine?: boolean;
  /** Makes changes of a task for Claude, after the user allowed them. */
  taskActions: TaskActions;
  /** Runs the AI. Claude Code, unless another one is given. */
  connect?: Connector;
}

export interface TaskContext extends SessionTask {
  /** NEW if the task has no files yet. */
  status: string;
  /** Where the task's input and output files belong. */
  dataPaths?: DataPaths;
}

export interface TurnOptions {
  /** The AI's program on this computer. */
  programPath: string;
  env: NodeJS.ProcessEnv;
  /** The session's task as it is now. */
  task?: TaskContext | undefined;
}

/** Tells Claude where the local files of a task belong. */
function fileNotes(taskId: string, dataPaths: DataPaths | undefined): string[] {
  const describe = (kind: 'input' | 'output') => {
    const [test, production] = [dataPaths?.test[kind], dataPaths?.production[kind]];
    if (!test && !production) return 'not defined';
    const show = (patterns: typeof test) =>
      Array.isArray(patterns)
        ? patterns.join(' or ')
        : patterns
          ? 'not on this computer'
          : 'not defined';
    return `${show(test)} for Test, ${show(production)} for Production`;
  };
  return [
    `Local files of this task, in folders of the automations library. Input: ${describe('input')}. Output: ${describe('output')}. This comes from local_files in the task’s manifest.yaml, or else from local_filesystem in project-config.yaml. A placeholder such as {client_id} is a value of the run.`,
    `Use exactly these folders in the documents and in the code, which chooses the one of its environment. Never keep data in Test/${taskId}, and never suggest it. If this task needs other folders, define them in its manifest.yaml, for example local_files: { input: "imports/zalando", output: "work/{env}/{client_id}/{task_id}" }. A value can also be a list, or none for files that aren’t on this computer. {env}, {task_id}, and {task_folder} are filled in. If the task has local files and their folder is not defined, don’t guess: see how similar tasks do it, suggest a folder, ask the user, and then define it. A deploy doesn’t copy these files.`,
    'If an input file isn’t there, ask the user to add it with "Add files" in the Files tab of the task’s page, and don’t give them commands for it. That needs a defined folder. Once the file is there, read the names of its columns yourself instead of asking.',
  ];
}

/** Tells Claude where things are, so that it doesn't have to search. */
function workspaceNotes(
  { brainPath, libraryPath, task }: StoredSession,
  isConfined: boolean,
  dataPaths: DataPaths | undefined,
): string {
  return [
    'You are working in a workspace of the Gitarius Automation Framework (GAF), from GAF Console.',
    `- Automations: ${libraryPath}, with Test/<task-id>, Production/<task-id>, and shared/. This is the current folder.`,
    `- Core knowledge (gaf-core-knowledge): ${brainPath}. The task catalog is task-registry/task-catalog.yaml.`,
    'Use the "gaf" skills for GAF work, starting with gaf-workflow-orchestrator.',
    'Only develop in Test. Production code is locked: it only changes when the user deploys a task. If a task has no copy in Test, tell the user and stop.',
    'Never edit the task catalog, and never run register-task.js, deploy-task.js, cancel-update.js, or publish-library.js yourself, even if a skill says so. The user deploys and retires tasks, cancels updates, and publishes libraries with buttons in GAF Console.',
    'The config.json files of the shared clients hold the user’s keys. Never open, search, change, or create them, and never name them in a command: the app refuses it. Only the user fills them in, also for Test. config.example.json shows which values a client needs. The code you run, such as node run.js, reads them itself. Never write or run code that prints, logs, or copies their values. If a value is missing, tell the user which one and in which file.',
    'To look at files, use the Read, Glob, and Grep tools, one file at a time. Commands interrupt the user with a question, so only use them for what those tools can’t do.',
    ...(isConfined
      ? [
          'The system keeps you and your commands inside the workspace and the temporary folders. "Operation not permitted" means that something is outside, and the user can’t allow it. Don’t look for a way around it. If you need a file from outside, ask the user to add it to the workspace. If a task needs files from outside to run, ask the user to run it with the "Run in Test" button.',
        ]
      : []),
    'To ask the user something, end your turn with the question.',
    ...(task
      ? [
          `This session is about one task: ${task.name} (${task.id}), in Test/${task.id}. Only change files of this task.`,
          `To register the task or change its status, use the ${CONSOLE_SERVER} tools register_task and set_task_status. They run the framework’s script after the user confirms, and refuse steps that aren’t possible yet.`,
          ...fileNotes(task.id, dataPaths),
          'To validate the task, go through every check of the Phase 3 checklist, run the task in Test, and show the user the result and the proof of each check. Never report a check as passed without proof. Save the results with save_validation_report. If nothing failed, ask for the status VALIDATED with set_task_status.',
          'If the user enters something for each run, such as a month, list it under parameters in manifest.yaml: name, label, type (text, number, date, month, or list), required, and optionally default, options, format, and help. The app builds a form from that list and runs node run.js --name value. The list must match what the code reads. Never list secrets.',
          'First read its definition and code. If it is unclear or incomplete what the task should do, ask before you build.',
          'If what the task should do changes, update task-definition.md first and nothing else, then end your turn with a short summary. Edit it with the Edit or Write tool, not with a command. The user approves the new definition with a button in GAF Console. Until then, other changes are refused.',
        ]
      : []),
  ].join('\n');
}

const STATUS_NOTES: Record<string, string> = {
  NEW:
    'The task has no files yet. Take everything you can from what the user sent, and never invent anything. ' +
    'Create only task-definition.md, manifest.yaml, and automation-doc.md, from the framework’s templates. ' +
    'Write "TODO: " and the question for every part that the user’s text doesn’t answer. Then use register_task, ' +
    'and end your turn with the questions that are still open.',
  DRAFT:
    'Phase 1: complete the task’s documents. Only those can be changed now. If the task is already in production, this is an update: raise VERSION. The user approves the definition with ' +
    '"Approve and start development" on the task’s page. That also updates the catalog with the definition’s values. Until then, the catalog can show older ones, such as "TODO". That is normal, so don’t report it as a problem.',
  APPROVED:
    'Only the task’s documents can be changed until the user selects "Approve and start development" on the task’s page.',
  IN_DEVELOPMENT: 'Phase 2 and 3: build, test, and validate the task in Test.',
  VALIDATED:
    'The task is ready to deploy. If you change any of its files, it must be validated again.',
  ACTIVE:
    'The task is in production, and its copy in Test can’t be changed yet. If the user wants a change, first start an ' +
    'update with set_task_status DRAFT. Production stays as it is until the user deploys the update.',
  DEPRECATED: 'The task is retired. It can’t be changed.',
};

/** Statuses in which only the task's documents can be changed, because its definition isn't approved. */
const BEFORE_DEVELOPMENT = new Set(['NEW', 'DRAFT', 'APPROVED']);
const NOT_CHANGEABLE = new Set(['ACTIVE', 'DEPRECATED']);

/** Sent with each message, because the status can change between messages. */
function withStatus(message: string, { status }: TaskContext): string {
  const note = `Task status now: ${status}. ${STATUS_NOTES[status] ?? ''}`.trim();
  return `${message}\n\n<gaf-console>${note}</gaf-console>`;
}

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
 * Holds conversations with an AI that the user installed, and applies the same rules to each one.
 * Every message starts it, and the next one resumes the same conversation, so nothing keeps
 * running in between.
 */
export class SessionManager {
  readonly #sessions = new Map<string, StoredSession>();
  readonly #turns = new Map<string, Turn>();
  readonly #connect: Connector;
  readonly #isConfined: boolean;
  #limits: PlanLimit[] = [];
  /** The approved definition of each task that Claude has worked on after Phase 1. */
  #definitions: Record<string, string> = {};
  #lastSave: Promise<void> = Promise.resolve();

  private constructor(
    private readonly folder: string,
    private readonly options: SessionManagerOptions,
  ) {
    this.#connect = options.connect ?? connectClaude;
    this.#isConfined = options.confine ?? canConfine();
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

  /** Remembers whether the definition as it is now is the one that the user approved. */
  async setApproved(libraryPath: string, taskId: string, isApproved: boolean): Promise<void> {
    this.#setDefinition(
      definitionKey(libraryPath, taskId),
      isApproved ? await readDefinition(libraryPath, taskId) : undefined,
    );
  }

  /** Throws if a task can't take a lifecycle step because of a session, other than `askingId`. */
  async checkAdvance(
    libraryPath: string,
    taskId: string,
    {
      approvesDefinition = false,
      askingId,
    }: { approvesDefinition?: boolean; askingId?: string } = {},
  ): Promise<void> {
    const isWorking = [...this.#turns.keys()].some((id) => {
      if (id === askingId) return false;
      const other = this.#find(id);
      return other.libraryPath === libraryPath && (!other.task || other.task.id === taskId);
    });
    if (isWorking) throw new Error('Claude is working. Wait until it finishes, or stop it first.');
    if (!approvesDefinition && (await this.definitionChange(libraryPath, taskId))) {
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
    await this.#prepareDefinition(session, options.task?.status);
    this.#runTurn(session, message, options, await this.#readProduction(session));
    return session.id;
  }

  async send(id: string, message: string, options: TurnOptions): Promise<void> {
    const session = this.#find(id);
    await this.#prepareDefinition(session, options.task?.status);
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
    const force = setTimeout(() => turn.run.kill(), STOP_GRACE_MS);
    turn.run.stop();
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
    return this.#isConfined ? undefined : readProduction(libraryPath);
  }

  /** Remembers the definition as it was before Claude could change it. */
  async #prepareDefinition(
    { libraryPath, task }: StoredSession,
    status: string | undefined,
  ): Promise<void> {
    if (!task || !status) return;
    const isBefore = BEFORE_DEVELOPMENT.has(status);
    // Before development, the user approves the definition with the lifecycle button.
    if (isBefore || this.#definitions[definitionKey(libraryPath, task.id)] === undefined) {
      await this.setApproved(libraryPath, task.id, !isBefore);
    }
  }

  /** The task's status right now, because Claude can change it during a turn. */
  async #readStatus({ brainPath, task }: StoredSession, turn: Turn): Promise<string | undefined> {
    if (!task) return undefined;
    try {
      const catalog = parseCatalog((await readText(path.join(brainPath, CATALOG_FILE))) ?? '');
      return catalog.entries.get(task.id)?.status ?? turn.status;
    } catch {
      return turn.status;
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
    { programPath, env, task }: TurnOptions,
    production: Map<string, string> | undefined,
  ): void {
    const prompt = message.trim();
    if (!prompt) throw new Error('Write a message first.');
    this.#checkFree(session);
    const { brainPath, libraryPath } = session;
    const source = session.task && {
      sessionId: session.id,
      brainPath,
      libraryPath,
      task: session.task,
    };

    const limits = { brainPath, libraryPath, pluginPath: this.options.pluginPath, env };
    const run = this.#connect({
      programPath,
      env,
      cwd: libraryPath,
      otherFolders: [brainPath],
      pluginPath: this.options.pluginPath,
      instructions: workspaceNotes(session, this.#isConfined, task?.dataPaths),
      prompt: task ? withStatus(prompt, task) : prompt,
      conversationId: session.claudeId,
      tools: source
        ? createConsoleTools({
            change: (change) => this.#change(turn, source, change),
            saveReport: (checks) => this.options.taskActions.saveReport(source, checks),
          })
        : [],
      secretFiles: [CLIENT_CONFIGS],
      ask: (call) => this.#ask(session, turn, call),
      ...(this.#isConfined && {
        wrapCommand: (program, args) => confinedCommand(limits, program, args),
      }),
    });
    const turn: Turn = {
      run,
      production,
      limits,
      folders: {
        brain: [brainPath, realPath(brainPath)],
        library: [libraryPath, realPath(libraryPath)],
      },
      draft: '',
      requests: new Map(),
      denied: new Set(),
      allowedChanges: new Map(),
      status: task?.status,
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
      for await (const event of turn.run.events) this.#receive(session, turn, event);
    } catch (error) {
      // The AI also ends this way after it reported a problem, or was stopped.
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
    await this.#prepareDefinition(session, await this.#readStatus(session, turn));
    this.#turns.delete(session.id);
    session.status = turn.stoppedByUser ? 'stopped' : turn.hasError ? 'failed' : 'idle';
    this.#changed(session);
  }

  #receive(session: StoredSession, turn: Turn, event: AgentEvent): void {
    switch (event.type) {
      case 'started':
        session.claudeId = event.conversationId;
        return;
      case 'delta':
        turn.draft += event.text;
        turn.notice ??= setTimeout(() => {
          turn.notice = undefined;
          this.options.onChange?.(toSummary(session));
        }, DRAFT_NOTICE_MS);
        return;
      case 'limits':
        this.#limits = event.limits;
        return;
      case 'usage':
        session.tokens += event.tokens;
        return;
      case 'text':
        turn.draft = '';
        session.entries.push({ kind: 'claude', text: event.text });
        break;
      case 'error':
        // The same problem is often reported more than once.
        if (turn.hasError || turn.stoppedByUser) return;
        turn.draft = '';
        this.#fail(session, turn, event.text);
        break;
      case 'tool': {
        const { id, name, input } = event;
        const folders = [...turn.folders.brain, ...turn.folders.library];
        const summary = summarizeTool(name, input, folders);
        session.entries.push({ kind: 'tool', id, name, summary, state: 'running' });
        break;
      }
      case 'tool-result': {
        const state = turn.denied.has(event.id) ? 'denied' : event.failed ? 'failed' : 'done';
        for (const entry of session.entries) {
          if (entry.kind === 'tool' && entry.id === event.id) entry.state = state;
        }
        break;
      }
    }
    this.#changed(session);
  }

  /** Asks the user, unless the change isn't allowed at all, or not at this point of the process. */
  async #ask(session: StoredSession, turn: Turn, toolCall: ToolCall): Promise<Answer> {
    const { tool, input } = toolCall;
    const refuse = (message: string): Answer => {
      turn.denied.add(toolCall.id);
      return { allow: false, message };
    };
    await this.#prepareDefinition(session, await this.#readStatus(session, turn));

    const { task, id: sessionId, brainPath, libraryPath } = session;
    const call = readToolCall(tool, input);
    if (call === 'report') return { allow: true };
    if (call && task) {
      const source = { sessionId, brainPath, libraryPath, task };
      let preview: ChangePreview;
      try {
        preview = await this.options.taskActions.preview(source, call);
      } catch (error) {
        return refuse(error instanceof Error ? error.message : String(error));
      }
      const answer = await this.#askUser(session, turn, toolCall, preview);
      if (answer.allow) {
        turn.allowedChanges.set(JSON.stringify(call), JSON.stringify(preview));
      }
      return answer;
    }

    const refusal = await this.#findRefusal(session, turn, toolCall);
    if (refusal) return refuse(refusal);
    const answer = await this.#askUser(session, turn, toolCall);
    if (!answer.allow) return answer;
    // The definition or the status may have changed while the question was open.
    const late = await this.#findRefusal(session, turn, toolCall);
    return late ? refuse(late) : answer;
  }

  /** Makes a change that the user has just allowed, if it's still the same change. */
  async #change(turn: Turn, source: ChangeSource, change: TaskChange): Promise<string> {
    const key = JSON.stringify(change);
    const allowed = turn.allowedChanges.get(key);
    turn.allowedChanges.delete(key);
    if (!allowed || turn.stoppedByUser) throw new Error('The user didn’t allow this.');
    const { taskActions } = this.options;
    if (JSON.stringify(await taskActions.preview(source, change)) !== allowed) {
      throw new Error('The files changed in the meantime, so nothing was done. Ask again.');
    }
    return taskActions.run(source, change);
  }

  /** Why Claude can't do something, even if the user would allow it. */
  async #findRefusal(
    session: StoredSession,
    turn: Turn,
    { tool, input }: ToolCall,
  ): Promise<string | undefined> {
    const { task, libraryPath } = session;
    if (changesProduction(tool, input, turn.folders, this.#isConfined)) {
      return (
        'Production code can’t be changed here, and the user can’t allow it. Make the change in ' +
        'Test, and the user deploys it later.' +
        (this.#isConfined
          ? ''
          : ' Commands that name the Production folder are refused too: use the Read, Edit, or Write tool.')
      );
    }
    if (usesClientConfig(tool, input, turn.folders)) {
      return (
        'The config.json files of the shared clients hold the user’s keys, so you can’t open or ' +
        'change them, and the user can’t allow it. Commands that name config.json are refused too. ' +
        'config.example.json shows which values a client needs. Code that you run, such as ' +
        'node run.js, can read them itself. If a value is missing, ask the user to fill it in.'
      );
    }
    if (changesCatalog(tool, input, turn.folders) || runsFrameworkScript(tool, input)) {
      return (
        'The task catalog only changes through GAF Console, which runs the framework’s scripts. ' +
        (task
          ? `Use the ${CONSOLE_SERVER} tools register_task and set_task_status. The user deploys and retires tasks, and publishes libraries.`
          : 'Ask the user to open the task and do it there.')
      );
    }
    if (this.#isConfined && !isCommand(tool)) {
      const isChange = canChangeFiles(tool);
      const outside = outsidePaths(tool, input, turn.folders);
      if (outside.some((file) => !isReachable(turn.limits, file, isChange))) {
        return (
          'This is outside the workspace, and the user can’t allow it. ' +
          (task
            ? 'If it’s an input file of the task, ask the user to add it with "Add files" in the Files tab of the task’s page.'
            : 'If you need the file, ask the user to copy it into the workspace.')
        );
      }
    }
    if (!task || !canChangeFiles(tool)) return undefined;

    const isDocument = isTaskDocument(tool, input, task.id, turn.folders);
    const status = (await this.#readStatus(session, turn)) ?? '';
    // Commands can be harmless, and nothing in their text proves it, so the user decides.
    if (!isCommand(tool)) {
      if (NOT_CHANGEABLE.has(status)) return STATUS_NOTES[status];
      if (BEFORE_DEVELOPMENT.has(status) && !isDocument) {
        return (
          'The user hasn’t approved the task’s definition yet, so only its documents can be ' +
          'changed: task-definition.md, manifest.yaml, and automation-doc.md. Complete them, and ' +
          'end your turn. The user then selects "Approve and start development" on the task’s page.'
        );
      }
    }
    if (!isDocument && (await this.definitionChange(libraryPath, task.id))) {
      return (
        'The task’s definition changed, and the user hasn’t approved it yet. ' +
        'Ask the user to approve it with the button below your answer, and end your turn. ' +
        'If the user asked you to correct the task’s documents, use the Edit tool.'
      );
    }
    return undefined;
  }

  async #askUser(
    session: StoredSession,
    turn: Turn,
    { id, tool, input, signal }: ToolCall,
    preview?: ChangePreview,
  ): Promise<Answer> {
    const status = await this.#readStatus(session, turn);
    return new Promise((resolve) => {
      const answer = (allow: boolean) => {
        if (!turn.requests.delete(id)) return;
        signal.removeEventListener('abort', cancel);
        if (!allow) turn.denied.add(id);
        session.status = turn.requests.size > 0 ? 'waiting' : 'working';
        this.#changed(session);
        resolve(
          allow
            ? { allow: true }
            : {
                allow: false,
                message: 'The user didn’t allow this. Continue without it, or ask what to do.',
              },
        );
      };
      const cancel = () => answer(false);
      const outside = outsidePaths(tool, input, turn.folders);
      const reason = [
        outside.length > 0 &&
          `Outside the workspace${this.#isConfined && isCommand(tool) ? ', so the system may refuse it' : ''}: ${outside.join(', ')}`,
        placeWarning(tool, input, turn.folders, session.task?.id),
        isCommand(tool) &&
          status !== undefined &&
          (BEFORE_DEVELOPMENT.has(status) || NOT_CHANGEABLE.has(status)) &&
          'The task isn’t in development, so this command shouldn’t change its code.',
      ]
        .filter(Boolean)
        .join('\n');
      turn.requests.set(id, {
        request: {
          ...describeRequest(id, tool, input, reason),
          isConfined: this.#isConfined,
          ...preview,
        },
        answer,
      });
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
