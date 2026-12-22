import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Options, query, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskActions } from './console-tools';
import { SessionManager } from './session-manager';

const workspace = { brainPath: '/shop/brain', libraryPath: '/shop/library' };
const turn = { claudePath: '/bin/claude', env: {} };
const usage = {
  input_tokens: 10,
  output_tokens: 5,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 100,
};

const message = (value: object) => value as unknown as SDKMessage;
const init = message({ type: 'system', subtype: 'init', session_id: 'claude-1' });
const says = (text: string, more: object = {}) =>
  message({ type: 'assistant', message: { content: [{ type: 'text', text }] }, ...more });
const uses = (id: string, name: string, input: object) =>
  message({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
const result = (id: string, isError = false) =>
  message({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError }] },
  });
const done = message({ type: 'result', subtype: 'success', is_error: false, result: '', usage });

type Script = (options: Options, prompt: string) => AsyncGenerator<SDKMessage>;

let folder: string;
let taskActions: { [K in keyof TaskActions]: ReturnType<typeof vi.fn<TaskActions[K]>> };
let calls: { prompt: string; options: Options }[];
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'gaf-sessions-'));
  calls = [];
  taskActions = {
    preview: vi.fn<TaskActions['preview']>(() =>
      Promise.resolve({ summary: 'Claude wants to change it', reason: 'Effect', details: [] }),
    ),
    run: vi.fn<TaskActions['run']>(() => Promise.resolve('Updated')),
    saveReport: vi.fn<TaskActions['saveReport']>(() => Promise.resolve()),
  };
});
afterEach(() => rm(folder, { recursive: true, maxRetries: 5 }));

/** Opens a manager in which `script` plays the part of Claude Code. */
function open(script: Script, onChange = vi.fn(), lockProduction = false) {
  const startQuery = (({ prompt, options }: { prompt: string; options: Options }) => {
    calls.push({ prompt, options });
    return Object.assign(script(options, prompt), {
      interrupt: () => {
        options.abortController?.abort();
        return Promise.resolve();
      },
    });
  }) as unknown as typeof query;
  return SessionManager.open(folder, {
    pluginPath: '/plugin',
    onChange,
    taskActions,
    startQuery,
    lockProduction,
  });
}

const ask = (
  options: Options,
  tool: string,
  input: Record<string, unknown>,
  id = 'tool-1',
  blockedPath?: string,
) =>
  options.canUseTool?.(tool, input, {
    ...(blockedPath && { blockedPath }),
    signal: options.abortController?.signal ?? new AbortController().signal,
    toolUseID: id,
    requestId: `request-${id}`,
  });

it('follows a conversation, continues it, and remembers it', async () => {
  const manager = await open(async function* (_options, prompt) {
    yield init;
    yield uses('t1', 'Read', { file_path: '/shop/library/Test/a/run.js' });
    yield result('t1');
    yield says(`Answer to ${prompt}`);
    yield done;
  });
  const id = await manager.start(workspace, '  First question\nwith details ', turn);
  await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
  expect(manager.get(id)).toMatchObject({
    title: 'First question',
    tokens: 115,
    entries: [
      { kind: 'user', text: 'First question\nwith details' },
      { kind: 'tool', name: 'Read', summary: path.join('library/Test/a/run.js'), state: 'done' },
      { kind: 'claude', text: 'Answer to First question\nwith details' },
    ],
  });
  expect(calls[0]?.options.resume).toBeUndefined();

  await manager.send(id, 'Second', turn);
  await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
  expect(calls[1]?.options.resume).toBe('claude-1');
  await manager.stopAll();

  const reopened = await open(async function* () {});
  expect(reopened.get(id)).toEqual(manager.get(id));
  expect(reopened.list(workspace)).toHaveLength(1);
  expect(reopened.list({ ...workspace, libraryPath: '/other' })).toEqual([]);
});

it('loads only the app’s own rules, and asks for everything else', async () => {
  const manager = await open(async function* () {
    yield done;
  });
  await manager.start(workspace, 'Hi', turn);
  await manager.stopAll();
  expect(calls[0]?.options).toMatchObject({
    cwd: '/shop/library',
    additionalDirectories: ['/shop/brain'],
    pathToClaudeCodeExecutable: '/bin/claude',
    settingSources: [],
    strictMcpConfig: true,
    permissionMode: 'default',
  });
  expect(calls[0]?.options.allowedTools).toBeUndefined();
});

it('waits for the user’s answer to each request', async () => {
  const answers: unknown[] = [];
  const manager = await open(async function* (options) {
    yield init;
    const command = { command: `echo ${'x'.repeat(5000)}; rm file` };
    yield uses('tool-1', 'Bash', command);
    answers.push(await ask(options, 'Bash', command));
    yield result('tool-1', true);
    const input = { file_path: '/shop/library/a.txt', content: 'hello' };
    yield uses('tool-2', 'Write', input);
    answers.push(await ask(options, 'Write', input, 'tool-2'));
    yield result('tool-2');
    yield done;
  });
  const id = await manager.start(workspace, 'Go', turn);

  await vi.waitFor(() => expect(manager.get(id).status).toBe('waiting'));
  const [request] = manager.get(id).requests;
  expect(request).toMatchObject({ tool: 'Bash', isCommand: true });
  // The end of a long command must be visible too.
  expect(request?.details[0]?.text).toMatch(/; rm file$/);
  manager.answer(id, 'request-tool-1', false);
  expect(() => manager.answer(id, 'request-tool-1', true)).toThrow('no longer waiting');

  await vi.waitFor(() => expect(manager.get(id).requests[0]?.tool).toBe('Write'));
  expect(manager.get(id).requests[0]).toMatchObject({
    file: '/shop/library/a.txt',
    isCommand: false,
    details: [{ label: 'New content', text: 'hello' }],
  });
  manager.answer(id, 'request-tool-2', true);
  await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
  expect(answers).toMatchObject([
    { behavior: 'deny' },
    { behavior: 'allow', updatedInput: { content: 'hello' } },
  ]);
  const states = manager.get(id).entries.flatMap((e) => (e.kind === 'tool' ? [e.state] : []));
  expect(states).toEqual(['denied', 'done']);
});

it.each([
  ['/shop/library/new.txt', undefined],
  ['/shop/library-2/new.txt', 'Outside the workspace: /shop/library-2/new.txt'],
])('warns only about paths outside the workspace: %s', async (blockedPath, reason) => {
  const manager = await open(async function* (options) {
    await ask(options, 'Bash', { command: 'touch new.txt' }, 'tool-1', blockedPath);
    yield done;
  });
  const id = await manager.start(workspace, 'Go', turn);
  await vi.waitFor(() => expect(manager.get(id).requests).toHaveLength(1));
  expect(manager.get(id).requests[0]?.reason).toBe(reason);
  await manager.stopAll();
});

it('stops while Claude is waiting, and never allows the request', async () => {
  let answer: unknown;
  const manager = await open(async function* (options) {
    yield init;
    yield uses('tool-1', 'Bash', { command: 'ls' });
    answer = await ask(options, 'Bash', { command: 'ls' });
    throw new Error('interrupted');
  });
  const id = await manager.start(workspace, 'Go', turn);
  await vi.waitFor(() => expect(manager.get(id).status).toBe('waiting'));
  expect(manager.active).toHaveLength(1);
  await expect(manager.start(workspace, 'Another', turn)).rejects.toThrow('already working');
  await manager.stop(id);
  expect(answer).toMatchObject({ behavior: 'deny' });
  expect(manager.active).toEqual([]);
  // Stopping isn't an error.
  expect(manager.get(id)).toMatchObject({ status: 'stopped', requests: [] });
  expect(manager.get(id).entries.some(({ kind }) => kind === 'error')).toBe(false);
});

it('explains a failure once, although it is reported three times', async () => {
  const manager = await open(async function* () {
    yield init;
    yield says('Not logged in', { error: 'authentication_failed' });
    yield message({ type: 'result', subtype: 'success', is_error: true, result: 'x', usage });
    throw new Error('Claude Code returned an error result');
  });
  const id = await manager.start(workspace, 'Hi', turn);
  await vi.waitFor(() => expect(manager.get(id).status).toBe('failed'));
  const errors = manager.get(id).entries.filter(({ kind }) => kind === 'error');
  expect(errors).toHaveLength(1);
  expect(errors[0]).toMatchObject({ text: expect.stringContaining('isn’t signed in') as string });
});

it('shows text while it is written, and reports plan limits', async () => {
  let finish = () => {};
  const onChange = vi.fn();
  const manager = await open(async function* () {
    yield init;
    for (const text of ['Hel', 'lo']) {
      const delta = { type: 'text_delta', text };
      const event = { type: 'content_block_delta', delta };
      yield message({ type: 'stream_event', parent_tool_use_id: null, event });
    }
    await new Promise<void>((resolve) => (finish = resolve));
    yield says('Hello');
    const five_hour = { utilization: 0.49, resetsAt: 1797891600 };
    yield message({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour } } });
    yield done;
  }, onChange);
  const id = await manager.start(workspace, 'Hi', turn);
  await vi.waitFor(() => expect(manager.get(id).draft).toBe('Hello'));
  await vi.waitFor(() => expect(onChange.mock.calls.length).toBeGreaterThan(1));
  finish();
  await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
  expect(manager.get(id).draft).toBe('');
  expect(manager.get(id).entries).toHaveLength(2);
  expect(manager.limits).toMatchObject([{ period: 'five-hour', usedPercent: 49 }]);
});

it('marks a session as stopped if the app closed during it, and skips damaged files', async () => {
  const manager = await open(async function* () {
    yield done;
  });
  const id = await manager.start(workspace, 'Hi', turn);
  await manager.stopAll();
  const file = path.join(folder, `${id}.json`);
  expect(await readdir(folder)).toEqual([`${id}.json`]);
  const stored = (await readFile(file, 'utf8')).replace(/"status":"\w+"/, '"status":"waiting"');
  await writeFile(file, stored);
  await writeFile(path.join(folder, 'broken.json'), '{');
  vi.spyOn(console, 'error').mockImplementationOnce(() => {});
  const reopened = await open(async function* () {});
  expect(reopened.get(id).status).toBe('stopped');
});

describe('a session about a task', () => {
  const task = { id: 'renamer', name: 'Renamer', status: 'IN_DEVELOPMENT' };
  const approved = '# Renamer\n- **STATUS**: IN_DEVELOPMENT\nList the names.\n';
  const changed = approved.replace('List the names', 'Copy the files');
  let root: string;
  let definition: string;
  let shop: { brainPath: string; libraryPath: string };
  const inTask = (name: string, id = 'renamer') => path.join(shop.libraryPath, 'Test', id, name);

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'gaf-shop-'));
    shop = { brainPath: path.join(root, 'brain'), libraryPath: path.join(root, 'library') };
    definition = inTask('task-definition.md');
    await mkdir(path.dirname(definition), { recursive: true });
    await writeFile(definition, approved);
  });
  afterEach(() => rm(root, { recursive: true, maxRetries: 5 }));

  it('tells Claude about the task and its current status', async () => {
    const manager = await open(async function* () {
      yield done;
    });
    const id = await manager.start(shop, 'Go', { ...turn, task });
    await manager.stopAll();
    expect(manager.list(shop)[0]?.task).toEqual({ id: 'renamer', name: 'Renamer' });
    expect(calls[0]?.prompt).toContain('Task status now: IN_DEVELOPMENT');
    expect(calls[0]?.options.systemPrompt).toMatchObject({
      append: expect.stringContaining('Renamer (renamer)') as string,
    });
    // The note is for Claude, not part of what the user wrote.
    expect(manager.get(id).entries).toEqual([{ kind: 'user', text: 'Go' }]);
  });

  it('refuses other changes until the user approves a changed definition', async () => {
    const answers: unknown[] = [];
    const change = (options: Options, file: string, id: string) =>
      ask(options, 'Write', { file_path: file, content: 'x' }, id);
    const manager = await open(async function* (options, prompt) {
      if (prompt.startsWith('Go')) {
        await writeFile(definition, changed);
        answers.push(await change(options, inTask('run.js'), 'code'));
        answers.push(await ask(options, 'Bash', { command: 'echo x > run.js' }, 'command'));
        // Its documents can still be corrected, with the user's permission as always.
        answers.push(await change(options, inTask('manifest.yaml'), 'document'));
      } else {
        answers.push(await change(options, inTask('run.js'), 'code-again'));
      }
      yield done;
    });
    const options = { ...turn, task };
    const id = await manager.start(shop, 'Go', options);
    await vi.waitFor(() => expect(manager.get(id).requests).toHaveLength(1));
    expect(manager.get(id).requests[0]?.file).toBe(inTask('manifest.yaml'));
    expect(answers).toMatchObject([{ behavior: 'deny' }, { behavior: 'deny' }]);
    await expect(manager.checkAdvance(shop.libraryPath, 'renamer')).rejects.toThrow('working');
    manager.answer(id, 'request-document', true);
    await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));

    await expect(manager.checkAdvance(shop.libraryPath, 'renamer')).rejects.toThrow('Approve it');
    await manager.checkAdvance(shop.libraryPath, 'another-task');
    expect(await manager.sessionDefinitionChange(id)).toEqual({ before: approved, after: changed });
    await manager.stopAll();
    // It isn't forgotten when the app restarts, or in another session.
    const reopened = await open(async function* () {});
    expect(await reopened.sessionDefinitionChange(id)).not.toBeNull();

    await expect(manager.approveDefinition(id, approved, options)).rejects.toThrow('meantime');
    await manager.approveDefinition(id, changed, options);
    await vi.waitFor(() => expect(manager.get(id).requests).toHaveLength(1));
    expect(manager.get(id).requests[0]?.file).toBe(inTask('run.js'));
    manager.answer(id, 'request-code-again', true);
    await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
    expect(await manager.sessionDefinitionChange(id)).toBeNull();
    await manager.checkAdvance(shop.libraryPath, 'renamer');
  });

  it('refuses a change that was allowed just before the definition changed', async () => {
    let answer: unknown;
    const manager = await open(async function* (options) {
      answer = await ask(options, 'Bash', { command: 'make' });
      yield done;
    });
    const id = await manager.start(shop, 'Go', { ...turn, task });
    await vi.waitFor(() => expect(manager.get(id).requests).toHaveLength(1));
    await writeFile(definition, changed);
    manager.answer(id, 'request-tool-1', true);
    await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
    expect(answer).toMatchObject({ behavior: 'deny' });
  });

  it('leaves the approval of a draft, and status changes, to the lifecycle', async () => {
    const manager = await open(async function* () {
      yield done;
    });
    const draft = { ...task, status: 'DRAFT' };
    const id = await manager.start(shop, 'Go', { ...turn, task: draft });
    await manager.stopAll();
    await writeFile(definition, changed);
    expect(await manager.sessionDefinitionChange(id)).toBeNull();
    await manager.send(id, 'Go on', { ...turn, task });
    await manager.stopAll();
    await writeFile(definition, changed.replace('IN_DEVELOPMENT', 'VALIDATED'));
    expect(await manager.sessionDefinitionChange(id)).toBeNull();
  });

  it.each([
    ['library/Test/renamer/run.js', undefined],
    ['library/Test/other/run.js', 'another task: other'],
    ['library/shared/utils/a.js', 'shared library'],
    ['brain/templates/a.md', 'core knowledge'],
  ])('warns about unusual places: %s', async (file, warning) => {
    const manager = await open(async function* (options) {
      await ask(options, 'Write', { file_path: path.join(root, file), content: '' });
      yield done;
    });
    const id = await manager.start(shop, 'Go', { ...turn, task });
    await vi.waitFor(() => expect(manager.get(id).requests).toHaveLength(1));
    const { reason } = manager.get(id).requests[0] ?? {};
    if (warning) expect(reason).toContain(warning);
    else expect(reason).toBeUndefined();
    await manager.stopAll();
  });

  const status = (value: string) => ({ ...turn, task: { ...task, status: value } });
  const catalog = async (value: string) => {
    const file = path.join(shop.brainPath, 'task-registry/task-catalog.yaml');
    await mkdir(path.dirname(file), { recursive: true });
    const entry = { name: 'Renamer', status: value, location: 'x', environment: 'test' };
    await writeFile(file, JSON.stringify({ version: '1.0', registered_tasks: { renamer: entry } }));
  };
  const write = (options: Options, file: string, id: string) =>
    ask(options, 'Write', { file_path: file, content: 'x' }, id);

  it.each(['NEW', 'DRAFT', 'APPROVED'])(
    'lets only the documents change before development: %s',
    async (value) => {
      const answers: unknown[] = [];
      const manager = await open(async function* (options) {
        answers.push(await write(options, inTask('run.js'), 'code'));
        void ask(options, 'Bash', { command: 'make' }, 'command');
        await write(options, inTask('task-definition.md'), 'document');
        yield done;
      });
      const id = await manager.start(shop, 'Go', status(value));
      await vi.waitFor(() => expect(manager.get(id).requests).toHaveLength(2));
      expect(answers).toMatchObject([{ behavior: 'deny' }]);
      // Both questions are prepared at the same time, so either can come first.
      const find = (name: string) =>
        manager.get(id).requests.find((request) => request.id === `request-${name}`);
      const command = find('command');
      const document = find('document');
      expect(document).toBeDefined();
      expect(command?.reason).toContain('isn’t in development');
      expect(document?.reason).toBeUndefined();
      await manager.stopAll();
    },
  );

  it.each(['ACTIVE', 'DEPRECATED'])('lets no file change while it’s %s', async (value) => {
    const answers: unknown[] = [];
    const manager = await open(async function* (options) {
      answers.push(await write(options, inTask('run.js'), 'code'));
      answers.push(await write(options, inTask('task-definition.md'), 'document'));
      yield done;
    });
    await manager.start(shop, 'Go', status(value));
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(answers).toMatchObject([{ behavior: 'deny' }, { behavior: 'deny' }]);
    await manager.stopAll();
  });

  it('follows a status that changes during the turn', async () => {
    await catalog('ACTIVE');
    const answers: unknown[] = [];
    const manager = await open(async function* (options) {
      answers.push(await write(options, definition, 'too-early'));
      await catalog('DRAFT');
      answers.push(await write(options, definition, 'document'));
      await writeFile(definition, changed);
      await catalog('IN_DEVELOPMENT');
      answers.push(await write(options, inTask('run.js'), 'code'));
      yield done;
    });
    const id = await manager.start(shop, 'Go', status('ACTIVE'));
    for (const request of ['request-document', 'request-code']) {
      await vi.waitFor(() => expect(manager.get(id).requests[0]?.id).toBe(request));
      manager.answer(id, request, true);
    }
    await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
    expect(answers).toMatchObject([
      { behavior: 'deny' },
      { behavior: 'allow' },
      { behavior: 'allow' },
    ]);
    // Approving a draft's definition doesn't leave anything to approve again.
    expect(await manager.sessionDefinitionChange(id)).toBeNull();
  });

  it('refuses direct changes of the catalog, and the framework’s scripts', async () => {
    const answers: unknown[] = [];
    const inBrain = (file: string) => path.join(shop.brainPath, file);
    const manager = await open(async function* (options) {
      answers.push(await write(options, inBrain('task-registry/task-catalog.yaml'), 'a'));
      answers.push(await write(options, inBrain('Task-Registry/Task-Catalog.yaml'), 'b'));
      for (const script of ['register-task.js p.json', 'deploy-task.js x']) {
        const command = `cd scripts && node "${inBrain('scripts')}"/${script}`;
        answers.push(await ask(options, 'Bash', { command }));
      }
      await ask(options, 'Bash', { command: 'sed -i s/a/b/ task-catalog.yaml' }, 'sed');
      yield done;
    });
    const id = await manager.start(shop, 'Go', { ...turn, task });
    await vi.waitFor(() => expect(manager.get(id).requests).toHaveLength(1));
    expect(manager.get(id).requests[0]?.reason).toContain('names the task catalog');
    expect(answers).toHaveLength(4);
    for (const answer of answers) expect(answer).toMatchObject({ behavior: 'deny' });
    await manager.stopAll();
  });

  /** Calls one of the app's own tools the way Claude Code does. */
  const callTool = async (options: Options, name: string, args: object) => {
    const server = options.mcpServers?.['gaf-console'] as unknown as {
      instance: {
        _registeredTools: Record<string, { handler: (args: object) => Promise<unknown> }>;
      };
    };
    return server.instance._registeredTools[name]?.handler(args);
  };
  const statusTool = 'mcp__gaf-console__set_task_status';

  it('changes the status only after the user allows exactly that change', async () => {
    const results: unknown[] = [];
    const manager = await open(async function* (options) {
      const validated = { status: 'VALIDATED' };
      results.push(await callTool(options, 'set_task_status', validated));
      await ask(options, statusTool, validated);
      results.push(await callTool(options, 'set_task_status', { status: 'DRAFT' }));
      results.push(await callTool(options, 'set_task_status', validated));
      // Each permission is for one change.
      results.push(await callTool(options, 'set_task_status', validated));
      yield done;
    });
    const id = await manager.start(shop, 'Go', { ...turn, task });
    await vi.waitFor(() => expect(manager.get(id).requests).toHaveLength(1));
    expect(manager.get(id).requests[0]).toMatchObject({
      summary: 'Claude wants to change it',
      reason: 'Effect',
    });
    expect(taskActions.run).not.toHaveBeenCalled();
    manager.answer(id, 'request-tool-1', true);
    await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
    expect(results).toMatchObject([
      { isError: true },
      { isError: true },
      { content: [{ text: 'Updated' }] },
      { isError: true },
    ]);
    expect(taskActions.run).toHaveBeenCalledOnce();
    expect(taskActions.run).toHaveBeenCalledWith(
      { sessionId: id, ...shop, task: { id: 'renamer', name: 'Renamer' } },
      { kind: 'status', status: 'VALIDATED' },
    );
  });

  it('doesn’t ask for a status that isn’t possible, and never offers a deploy', async () => {
    const answers: unknown[] = [];
    taskActions.preview.mockRejectedValue(new Error('Validate the task first.'));
    const manager = await open(async function* (options) {
      answers.push(await ask(options, statusTool, { status: 'VALIDATED' }));
      void ask(options, statusTool, { status: 'ACTIVE' }, 'deploy');
      answers.push(await ask(options, 'mcp__gaf-console__save_validation_report', { checks: [] }));
      yield done;
    });
    const id = await manager.start(shop, 'Go', { ...turn, task });
    await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
    expect(answers).toMatchObject([
      { behavior: 'deny', message: 'Validate the task first.' },
      { behavior: 'allow' },
    ]);
    expect(taskActions.preview).toHaveBeenCalledOnce();
    expect(taskActions.run).not.toHaveBeenCalled();
  });

  it.each([true, false])('never lets production code change (locked: %s)', async (locked) => {
    const production = path.join(shop.libraryPath, 'Production/renamer/run.js');
    const write = { file_path: production, content: '' };
    const answers: unknown[] = [];
    const manager = await open(
      async function* (options) {
        answers.push(await ask(options, 'Write', write));
        answers.push(await ask(options, 'Edit', { file_path: 'production/new/run.js' }));
        if (!locked) {
          for (const command of ['cp a Production/renamer/run.js', 'cd "production"; rm run.js']) {
            answers.push(await ask(options, 'Bash', { command }));
          }
        }
        // This is about a setting, not the folder, so the user decides.
        await ask(options, 'Bash', { command: 'NODE_ENV=production node run.js' }, 'fine');
        yield done;
      },
      undefined,
      locked,
    );
    const id = await manager.start(shop, 'Go', { ...turn, task });
    await vi.waitFor(() => expect(manager.get(id).requests).toHaveLength(1));
    expect(manager.get(id).requests[0]?.id).toBe('request-fine');
    expect(answers).toHaveLength(locked ? 2 : 4);
    for (const answer of answers) expect(answer).toMatchObject({ behavior: 'deny' });
    expect(calls[0]?.options.spawnClaudeCodeProcess !== undefined).toBe(locked);
    await manager.stopAll();
  });

  it('reports production files that changed where the system can’t lock them', async () => {
    const production = path.join(shop.libraryPath, 'Production', 'renamer');
    await mkdir(production, { recursive: true });
    await writeFile(path.join(production, 'run.js'), 'old');
    const manager = await open(async function* () {
      await writeFile(path.join(production, 'run.js'), 'changed');
      yield done;
    });
    const id = await manager.start(shop, 'Go', { ...turn, task });
    await vi.waitFor(() => expect(manager.get(id).status).toBe('failed'));
    expect(manager.get(id).entries.at(-1)).toMatchObject({
      kind: 'error',
      text: expect.stringContaining(path.join('Production', 'renamer', 'run.js')) as string,
    });
  });
});
