import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentEvent, AgentRequest } from './connector';
import type { TaskActions } from './console-tools';
import { SessionManager } from './session-manager';

const workspace = { brainPath: '/shop/brain', libraryPath: '/shop/library' };
const turn = { programPath: '/bin/claude', env: {} };
const init: AgentEvent = { type: 'started', conversationId: 'claude-1' };
const says = (text: string): AgentEvent => ({ type: 'text', text });
const uses = (id: string, name: string, input: Record<string, unknown>): AgentEvent => ({
  type: 'tool',
  id,
  name,
  input,
});
const result = (id: string, failed = false): AgentEvent => ({ type: 'tool-result', id, failed });
const done: AgentEvent = { type: 'usage', tokens: 115 };

type Script = (request: AgentRequest, prompt: string) => AsyncGenerator<AgentEvent>;

let folder: string;
let taskActions: { [K in keyof TaskActions]: ReturnType<typeof vi.fn<TaskActions[K]>> };
let calls: AgentRequest[];
let stopped: AbortController;
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'gaf-sessions-'));
  calls = [];
  stopped = new AbortController();
  taskActions = {
    preview: vi.fn<TaskActions['preview']>(() =>
      Promise.resolve({ summary: 'Claude wants to change it', reason: 'Effect', details: [] }),
    ),
    run: vi.fn<TaskActions['run']>(() => Promise.resolve('Updated')),
    saveReport: vi.fn<TaskActions['saveReport']>(() => Promise.resolve()),
  };
});
afterEach(() => rm(folder, { recursive: true, maxRetries: 5 }));

/** Opens a manager in which `script` plays the part of the AI. */
function open(script: Script, onChange = vi.fn(), confine = false) {
  return SessionManager.open(folder, {
    pluginPath: '/plugin',
    onChange,
    taskActions,
    confine,
    connect: (request) => {
      calls.push(request);
      const stop = () => stopped.abort();
      return { events: script(request, request.prompt), stop, kill: stop };
    },
  });
}

const ask = (request: AgentRequest, tool: string, input: Record<string, unknown>, id = 'tool-1') =>
  request.ask({ id, tool, input, signal: stopped.signal });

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
  expect(calls[0]?.conversationId).toBeUndefined();

  await manager.send(id, 'Second', turn);
  await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
  expect(calls[1]?.conversationId).toBe('claude-1');
  await manager.stopAll();

  const reopened = await open(async function* () {});
  expect(reopened.get(id)).toEqual(manager.get(id));
  expect(reopened.list(workspace)).toHaveLength(1);
  expect(reopened.list({ ...workspace, libraryPath: '/other' })).toEqual([]);
});

it('tells the AI where to work', async () => {
  const manager = await open(async function* () {
    yield done;
  });
  await manager.start(workspace, 'Hi', turn);
  await manager.stopAll();
  expect(calls[0]).toMatchObject({
    programPath: '/bin/claude',
    cwd: '/shop/library',
    otherFolders: ['/shop/brain'],
    pluginPath: '/plugin',
    tools: [],
  });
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
  manager.answer(id, 'tool-1', false);
  expect(() => manager.answer(id, 'tool-1', true)).toThrow('no longer waiting');

  await vi.waitFor(() => expect(manager.get(id).requests[0]?.tool).toBe('Write'));
  expect(manager.get(id).requests[0]).toMatchObject({
    file: '/shop/library/a.txt',
    isCommand: false,
    details: [{ label: 'New content', text: 'hello' }],
  });
  manager.answer(id, 'tool-2', true);
  await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
  expect(answers).toMatchObject([{ allow: false }, { allow: true }]);
  const states = manager.get(id).entries.flatMap((e) => (e.kind === 'tool' ? [e.state] : []));
  expect(states).toEqual(['denied', 'done']);
});

it.each([
  ['Write', { file_path: '/shop/library/new.txt' }, undefined],
  ['Write', { file_path: '/shop/library-2/new.txt' }, '/shop/library-2/new.txt'],
  ['Bash', { command: 'touch new.txt 2>/dev/null' }, undefined],
  ['Bash', { command: '/usr/bin/time node run.js' }, undefined],
  ['Bash', { command: 'curl https://example.com/a' }, undefined],
  ['Bash', { command: 'cat "/shop/library/my file.txt" ./a/b.txt' }, undefined],
  ['Bash', { command: 'cp a.txt ../other/a.txt' }, '/shop/other/a.txt'],
  ['Bash', { command: 'sh -c "cat /secret/key"' }, '/secret/key'],
  ['Bash', { command: 'node run.js --out=/secret/out' }, '/secret/out'],
  ['Bash', { command: 'cat ~/.profile' }, path.join(homedir(), '.profile')],
])('warns only about paths outside the workspace: %s %j', async (tool, input, outside) => {
  const manager = await open(async function* (options) {
    await ask(options, tool, input);
    yield done;
  });
  const id = await manager.start(workspace, 'Go', turn);
  await vi.waitFor(() => expect(manager.get(id).requests).toHaveLength(1));
  const { reason } = manager.get(id).requests[0] ?? {};
  // On Windows, these paths get a drive letter.
  if (outside) expect(reason).toBe(`Outside the workspace: ${path.resolve(outside)}`);
  else expect(reason).toBeUndefined();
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
  expect(answer).toMatchObject({ allow: false });
  expect(manager.active).toEqual([]);
  // Stopping isn't an error.
  expect(manager.get(id)).toMatchObject({ status: 'stopped', requests: [] });
  expect(manager.get(id).entries.some(({ kind }) => kind === 'error')).toBe(false);
});

it('explains a failure once, although it is reported three times', async () => {
  const manager = await open(async function* () {
    yield init;
    yield { type: 'error', text: 'Not signed in' };
    yield { type: 'error', text: 'Failed' };
    throw new Error('Ended unexpectedly');
  });
  const id = await manager.start(workspace, 'Hi', turn);
  await vi.waitFor(() => expect(manager.get(id).status).toBe('failed'));
  const errors = manager.get(id).entries.filter(({ kind }) => kind === 'error');
  expect(errors).toEqual([{ kind: 'error', text: 'Not signed in' }]);
});

it('shows text while it is written, and reports plan limits', async () => {
  let finish = () => {};
  const onChange = vi.fn();
  const manager = await open(async function* () {
    yield init;
    for (const text of ['Hel', 'lo']) yield { type: 'delta', text };
    await new Promise<void>((resolve) => (finish = resolve));
    yield says('Hello');
    yield { type: 'limits', limits: [{ period: 'five-hour', usedPercent: 49 }] };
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
  const task = {
    id: 'renamer',
    name: 'Renamer',
    status: 'IN_DEVELOPMENT',
    dataPaths: {
      test: { input: ['work/Test/input/Renamer', 'imports'], output: 'none' as const },
      production: { input: ['work/Production/input/Renamer'] },
    },
  };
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
    expect(calls[0]?.instructions).toContain('Renamer (renamer)');
    expect(calls[0]?.instructions).toContain(
      'Input: work/Test/input/Renamer or imports for Test, work/Production/input/Renamer for ' +
        'Production. Output: not on this computer for Test, not defined for Production.',
    );
    // The note is for Claude, not part of what the user wrote.
    expect(manager.get(id).entries).toEqual([{ kind: 'user', text: 'Go' }]);
  });

  it('refuses other changes until the user approves a changed definition', async () => {
    const answers: unknown[] = [];
    const change = (options: AgentRequest, file: string, id: string) =>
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
    expect(answers).toMatchObject([{ allow: false }, { allow: false }]);
    await expect(manager.checkAdvance(shop.libraryPath, 'renamer')).rejects.toThrow('working');
    manager.answer(id, 'document', true);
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
    manager.answer(id, 'code-again', true);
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
    manager.answer(id, 'tool-1', true);
    await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
    expect(answer).toMatchObject({ allow: false });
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
  const write = (options: AgentRequest, file: string, id: string) =>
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
      expect(answers).toMatchObject([{ allow: false }]);
      // Both questions are prepared at the same time, so either can come first.
      const find = (name: string) =>
        manager.get(id).requests.find((request) => request.id === name);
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
    expect(answers).toMatchObject([{ allow: false }, { allow: false }]);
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
    for (const request of ['document', 'code']) {
      await vi.waitFor(() => expect(manager.get(id).requests[0]?.id).toBe(request));
      manager.answer(id, request, true);
    }
    await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
    expect(answers).toMatchObject([{ allow: false }, { allow: true }, { allow: true }]);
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
    for (const answer of answers) expect(answer).toMatchObject({ allow: false });
    await manager.stopAll();
  });

  const callTool = (options: AgentRequest, name: string, input: Record<string, unknown>) =>
    Promise.resolve(options.tools.find((tool) => tool.name === name)?.run(input)).catch(String);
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
    manager.answer(id, 'tool-1', true);
    await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
    expect(results).toEqual([
      expect.stringContaining('didn’t allow'),
      expect.stringContaining('didn’t allow'),
      'Updated',
      expect.stringContaining('didn’t allow'),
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
      { allow: false, message: 'Validate the task first.' },
      { allow: true },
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
    expect(manager.get(id).requests[0]?.id).toBe('fine');
    expect(answers).toHaveLength(locked ? 2 : 4);
    for (const answer of answers) expect(answer).toMatchObject({ allow: false });
    expect(calls[0]?.wrapCommand !== undefined).toBe(locked);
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

it('refuses files outside the workspace without asking, if the system would block them', async () => {
  const answers: unknown[] = [];
  const file = path.join(homedir(), 'gaf-not-in-the-workspace', 'a.txt');
  const manager = await open(
    async function* (request) {
      yield init;
      answers.push(await ask(request, 'Read', { file_path: file }));
      answers.push(await ask(request, 'Write', { file_path: file, content: 'x' }, 'tool-2'));
      yield done;
    },
    undefined,
    true,
  );
  const id = await manager.start(workspace, 'Look', turn);
  await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
  const refused = expect.objectContaining({
    allow: false,
    message: expect.stringContaining('copy it into the workspace') as string,
  }) as unknown;
  expect(answers).toEqual([refused, refused]);
  expect(calls[0]?.instructions).toContain('Operation not permitted');
});

it.each([
  ['Read', { file_path: '/shop/library/shared/clients/odoo/config.json' }, false],
  ['Grep', { pattern: 'key', path: 'shared/clients/odoo/Config.json' }, false],
  ['Write', { file_path: '/shop/library/shared/clients/new/config.json', content: '{}' }, false],
  ['Bash', { command: 'cat shared/clients/odoo/config.json' }, false],
  ['Bash', { command: 'cd shared/clients/odoo && node -p "require(\'./config.json\')"' }, false],
  ['Bash', { command: 'git show abc:shared/clients/odoo/config.json' }, false],
  ['Read', { file_path: '/shop/library/shared/clients/odoo/config.example.json' }, true],
  ['Bash', { command: 'cat shared/clients/odoo/config.example.json' }, true],
  ['Bash', { command: 'node Test/a/run.js --month 2026-08' }, true],
  ['Write', { file_path: '/shop/library/Test/a/config.json', content: '{}' }, true],
])('never lets the AI use a client’s config file: %s %o', async (tool, input, isAsked) => {
  let answer: unknown;
  const manager = await open(async function* (request) {
    answer = await ask(request, tool, input);
    yield done;
  });
  const id = await manager.start(workspace, 'Hi', turn);
  if (isAsked) {
    await vi.waitFor(() => expect(manager.get(id).status).toBe('waiting'));
    manager.answer(id, 'tool-1', true);
  }
  await vi.waitFor(() => expect(manager.get(id).status).toBe('idle'));
  if (isAsked) expect(answer).toEqual({ allow: true });
  else expect(JSON.stringify(answer)).toMatch(/"allow":false.*hold the user’s keys/);
  expect(calls[0]?.secretFiles).toEqual(['shared/clients/**/config.json']);
});
