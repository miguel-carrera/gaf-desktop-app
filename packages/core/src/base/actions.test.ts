import { execFile } from 'node:child_process';
import { appendFile, cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionLog } from '../actions/action-log';
import { ActionRunner, type PlannedAction } from '../actions/action-runner';
import type { TaskRegistration } from '../adapter/types';
import { copySample, installScripts } from '../testing/sample';
import { BaseActions } from './actions';
import { BaseAdapter } from './base-adapter';

const newTask: TaskRegistration = {
  id: 'stock-count',
  name: 'Stock Count',
  version: '1.0.0',
  complexityTier: 'SIMPLE',
  owner: 'Warehouse',
  trigger: 'MANUAL',
  businessGoal: 'Count: "all" items',
  successMetric: 'No differences',
};

type Sample = Awaited<ReturnType<typeof copySample>>;

/** Every file of the workspace, without the times that the scripts write. */
async function snapshot({ root }: Sample) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !file.includes('node_modules'));
  const contents = await Promise.all(
    files.map(async (file) => {
      const text = await readFile(file, 'utf8');
      const stable = text.replace(/^(\s*(?:last_updated|registered_at): ).*$/gm, '$1');
      return [path.relative(root, file), stable] as const;
    }),
  );
  return Object.fromEntries(contents);
}

describe('BaseActions', () => {
  let sample: Sample;
  let adapter: BaseAdapter;
  let actions: BaseActions;
  const runner = new ActionRunner();
  const run = (action: PlannedAction) => runner.run(action, sample, process.execPath);
  const advance = async (taskId: string, status: string) =>
    run(await actions.advance(taskId, status));
  const nextStep = async (taskId: string) => (await adapter.getTask(taskId)).nextStep;

  beforeEach(async () => {
    // pnpm sets this, which would let the scripts find packages that aren't installed for them.
    vi.stubEnv('NODE_PATH', undefined);
    sample = await copySample();
    await installScripts(sample.brainPath);
    adapter = new BaseAdapter(sample);
    actions = new BaseActions(sample, adapter);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await sample.remove();
  });

  it('takes a task from draft to active, with the same files as in a terminal', async () => {
    const terminal = await copySample();
    try {
      await installScripts(terminal.brainPath);

      const id = 'customer-feedback-digest';
      for (const status of ['APPROVED', 'IN_DEVELOPMENT', 'VALIDATED', 'ACTIVE', 'DEPRECATED']) {
        expect(await nextStep(id)).toEqual({ status });
        expect(await advance(id, status)).toMatchObject({ exitCode: 0, succeeded: true });
        // No issues: the catalog and task-definition.md agree after every step.
        expect(await adapter.getTask(id)).toMatchObject({ status, issues: [] });
      }
      expect(await nextStep(id)).toBeUndefined();

      const payload = path.join(terminal.root, 'payload.json');
      const script = (...args: string[]) =>
        promisify(execFile)(process.execPath, args, {
          cwd: path.join(terminal.brainPath, 'scripts'),
          env: { ...process.env, AUTOMATIONS_LIBRARY_PATH: terminal.libraryPath },
        });
      for (const status of ['APPROVED', 'IN_DEVELOPMENT', 'VALIDATED', 'ACTIVE', 'DEPRECATED']) {
        if (status === 'ACTIVE') {
          await script('deploy-task.js', id);
        } else {
          await writeFile(payload, JSON.stringify({ task_id: id, status }));
          await script('register-task.js', payload);
        }
      }
      await rm(payload);

      const result = await snapshot(sample);
      expect(Object.keys(result)).toContain(
        path.join('gaf-automations-library', 'Production', id, 'run.js'),
      );
      expect(result).toEqual(await snapshot(terminal));
    } finally {
      await terminal.remove();
    }
  }, 30_000);

  it('offers only the next step, and explains what blocks it', async () => {
    await expect(actions.advance('customer-feedback-digest', 'ACTIVE')).rejects.toThrow('changed');
    await expect(actions.advance('legacy-order-export', 'ACTIVE')).rejects.toThrow('changed');
    await expect(actions.advance('discount-code-importer', 'APPROVED')).rejects.toThrow('changed');

    // Older versions of the framework don't have the status.
    const values = path.join(sample.brainPath, 'schemas/allowed-values.md');
    await writeFile(values, (await readFile(values, 'utf8')).replace(/^.*`VALIDATED`.*\n/m, ''));
    await expect(actions.advance('invoice-file-renamer', 'VALIDATED')).rejects.toThrow(
      'doesn’t have the Validated status',
    );
  });

  it('refuses to deploy a task with unpublished libraries, until they are replaced', async () => {
    const id = 'weekly-returns-report';
    const manifest = path.join(sample.libraryPath, 'Test', id, 'manifest.yaml');
    const original = await readFile(manifest, 'utf8');
    await writeFile(manifest, original.replace('log-writer_v1.0.0', 'log-writer'));
    expect((await adapter.getTask(id)).unpublishedLibraries).toEqual(['clients/log-writer']);
    await expect(actions.advance(id, 'ACTIVE')).rejects.toThrow('aren’t published');

    const record = await run(await actions.publish('clients', 'log-writer', 'minor'));
    expect(record).toMatchObject({
      command: 'node scripts/publish-library.js clients log-writer minor',
      succeeded: true,
    });
    await writeFile(manifest, original.replace('log-writer_v1.0.0', 'log-writer_v1.1.0'));
    expect((await actions.advance(id, 'ACTIVE')).effect).not.toContain('replaces');
    expect((await advance(id, 'ACTIVE')).succeeded).toBe(true);
    expect(await adapter.getTask(id)).toMatchObject({ status: 'ACTIVE', issues: [] });
  });

  it('depends on a framework that deploys only validated tasks', async () => {
    const deploy = (id: string) =>
      run({ title: 'Deploy', effect: '', script: 'deploy-task.js', args: [id] });
    const before = await snapshot(sample);
    expect(await deploy('invoice-file-renamer')).toMatchObject({
      exitCode: 1,
      output: expect.stringContaining('its status is IN_DEVELOPMENT') as string,
    });
    expect((await deploy('discount-code-importer')).output).toContain('it is not registered');
    expect(await snapshot(sample)).toEqual(before);
  });

  it('depends on a framework that keeps the rest of a definition unchanged', async () => {
    const id = 'customer-feedback-digest';
    const file = path.join(sample.libraryPath, 'Test', id, 'task-definition.md');
    const original = (await readFile(file, 'utf8')).replace(/\r?\n/g, '\r\n');
    await writeFile(file, original);
    expect((await advance(id, 'APPROVED')).output).toContain('Updated STATUS in:');
    expect(await readFile(file, 'utf8')).toBe(
      original.replace('**STATUS**: DRAFT', '**STATUS**: APPROVED'),
    );

    // Other changes to the catalog leave the definition alone.
    const update = { title: '', effect: '', script: 'register-task.js', args: [] };
    const record = await run({ ...update, payload: { task_id: id, version: '1.0.1' } });
    expect(record.succeeded).toBe(true);
    expect(record.output).not.toContain('Updated STATUS in:');

    // A location outside the library is never written to.
    const outside = path.join(sample.root, 'task-definition.md');
    await writeFile(outside, 'STATUS: DRAFT');
    await run({ ...update, payload: { task_id: id, status: 'APPROVED', location: '..' } });
    expect(await readFile(outside, 'utf8')).toBe('STATUS: DRAFT');
  });

  it('says when a deploy replaces files', async () => {
    const id = 'weekly-returns-report';
    await cp(
      path.join(sample.libraryPath, 'Test', id),
      path.join(sample.libraryPath, 'Production', id),
      { recursive: true },
    );
    expect((await actions.advance(id, 'ACTIVE')).effect).toContain('can’t be undone');
  });

  it('lists shared libraries and refuses to publish others', async () => {
    expect(await adapter.listLibraries()).toEqual([
      { category: 'clients', name: 'log-writer', hasDevelopmentFolder: true, versions: ['1.0.0'] },
      { category: 'utils', name: 'csv-summary', hasDevelopmentFolder: true, versions: [] },
    ]);
    await expect(actions.publish('..', 'Test', 'patch')).rejects.toThrow('no development folder');
    await expect(actions.publish('utils', 'csv-summary', 'x' as 'patch')).rejects.toThrow('Choose');
  });

  it('registers a new task as a draft', async () => {
    const action = await actions.register({ ...newTask, name: '  Stock Count ' });
    expect(await run(action)).toMatchObject({ title: 'Register Stock Count', succeeded: true });
    expect(await adapter.getTask('stock-count')).toMatchObject({
      name: 'Stock Count',
      status: 'DRAFT',
      environment: 'test',
      location: 'Test/stock-count',
      businessGoal: 'Count: "all" items',
      // Its folder comes later, so the next step has to wait.
      nextStep: { status: 'APPROVED', blockedBy: 'The task’s folder is missing.' },
    });
  });

  it('registers a task that already has a folder', async () => {
    const id = 'discount-code-importer';
    const before = await adapter.getTask(id);
    const action = await actions.register({ ...newTask, id });
    expect(action.payload).toMatchObject({ status: before.status, environment: 'test' });
    expect((await run(action)).succeeded).toBe(true);
    const after = await adapter.getTask(id);
    expect(after).toMatchObject({ inCatalog: true, status: before.status, issues: [] });
  });

  it('checks the form', async () => {
    const register = (values: Partial<TaskRegistration>) =>
      actions.register({ ...newTask, ...values });
    // register-task.js would change the existing task.
    await expect(register({ id: 'invoice-file-renamer' })).rejects.toThrow('already has');
    await expect(register({ id: '../outside' })).rejects.toThrow('lowercase');
    await expect(register({ version: '1' })).rejects.toThrow('1.0.0');
    await expect(register({ owner: ' ', trigger: 'NEVER' })).rejects.toThrow(
      'The owner is missing.\nChoose a trigger.',
    );
  });

  it('shows why a script failed, and says how to set the scripts up', async () => {
    const action = await actions.register(newTask);
    const failed = await run({ ...action, payload: { task_id: 'x' } });
    expect(failed).toMatchObject({ exitCode: 1, succeeded: false });
    expect(failed.output).toContain('Missing required fields for new task');

    await rm(path.join(sample.brainPath, 'scripts/node_modules'), { recursive: true });
    const { output, succeeded } = await run(action);
    expect(succeeded).toBe(false);
    expect(output).toContain('npm install --prefix');

    const notStarted = await runner.run(action, sample, path.join(sample.root, 'no-node'));
    expect(notStarted.output).toContain('ENOENT');
    expect(notStarted.succeeded).toBe(false);
  });

  it('runs one script at a time', async () => {
    const ids = ['one', 'two', 'three', 'four'];
    const plans = await Promise.all(ids.map((id) => actions.register({ ...newTask, id })));
    await Promise.all(plans.map(run));
    const { tasks } = await adapter.listTasks();
    expect(tasks.map(({ id }) => id)).toEqual(expect.arrayContaining(ids));
  });

  it('remembers actions for each workspace', async () => {
    const file = path.join(sample.root, 'data/actions.jsonl');
    const log = new ActionLog(file);
    expect(await log.list('/brain')).toEqual([]);
    const record = await run(await actions.register(newTask));
    await log.add('/brain', record);
    await log.add('/other', { ...record, id: 'other' });
    await appendFile(file, '{"cut o\n');
    await log.add('/brain', { ...record, id: 'newest' });
    expect(await new ActionLog(file).list('/brain')).toEqual([{ ...record, id: 'newest' }, record]);
  });
});
