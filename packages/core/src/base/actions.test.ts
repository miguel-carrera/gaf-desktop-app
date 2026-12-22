import { execFile } from 'node:child_process';
import { access, appendFile, cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionLog } from '../actions/action-log';
import { ActionRunner, type PlannedAction } from '../actions/action-runner';
import type { TaskRegistration } from '../adapter/types';
import { copySample, installScripts } from '../testing/sample';
import { BaseActions } from './actions';
import { BaseAdapter } from './base-adapter';
import { CATALOG_FILE, parseCatalog } from './catalog';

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
      const stable = text.replace(/^(\s*(?:last_updated|registered_at|deployed_at): ).*$/gm, '$1');
      return [path.relative(root, file), stable] as const;
    }),
  );
  return Object.fromEntries(contents);
}

/** Fills in what the sample's draft still leaves open. */
async function completeDraft({ libraryPath }: Sample) {
  const file = path.join(libraryPath, 'Test/customer-feedback-digest/task-definition.md');
  await writeFile(file, (await readFile(file, 'utf8')).replaceAll('TODO: ', ''));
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
      expect(await nextStep(id)).toMatchObject({
        blockedBy: 'The definition isn’t complete yet. Still missing: Output format.',
      });
      await expect(advance(id, 'IN_DEVELOPMENT')).rejects.toThrow('Output format');
      await Promise.all([sample, terminal].map(completeDraft));
      for (const status of ['IN_DEVELOPMENT', 'VALIDATED', 'ACTIVE']) {
        expect(await nextStep(id)).toEqual({ status });
        expect(await advance(id, status)).toMatchObject({ exitCode: 0, succeeded: true });
        // No issues: the catalog and task-definition.md agree after every step.
        expect(await adapter.getTask(id)).toMatchObject({ status, issues: [] });
      }
      expect(await adapter.getTask(id)).toMatchObject({
        nextStep: { status: 'DRAFT' },
        otherStep: { status: 'DEPRECATED' },
      });
      await advance(id, 'DEPRECATED');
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

  it('updates a deployed task in Test, while its production version stays in use', async () => {
    const id = 'low-stock-alert';
    const production = path.join(sample.libraryPath, 'Production', id);
    const definition = path.join(sample.libraryPath, 'Test', id, 'task-definition.md');
    const readOnly = new BaseAdapter(sample, Date.now, () => [], true);
    const before = await readOnly.getTask(id);
    const { version } = before;
    expect((await adapter.getTask(id)).production).toEqual({ version });

    expect((await advance(id, 'DRAFT')).succeeded).toBe(true);
    const update = await adapter.getTask(id);
    expect(update).toMatchObject({
      status: 'DRAFT',
      environment: 'test',
      location: `Test/${id}`,
      production: { version },
      runnableIn: ['test', 'production'],
      issues: [],
    });
    expect(await adapter.getRunFolder(update, 'production')).toBe(production);
    // Another tool can leave the environment as it was. Production must still mean Production.
    const mixed = { ...update, environment: 'production' as const };
    expect(await adapter.getRunFolder(mixed, 'production')).toBe(production);

    // The approved definition also updates the catalog.
    const text = await readFile(definition, 'utf8');
    await writeFile(definition, text.replace(/(\*\*VERSION\*\*: ).*/, '$19.0'));
    const action = await actions.advance(id, 'IN_DEVELOPMENT');
    expect(action.payload).toMatchObject({ status: 'APPROVED', version: '9.0.0' });
    expect(action.nextPayload).toEqual({ task_id: id, status: 'IN_DEVELOPMENT' });
    const record = await run(action);
    expect(record.command.split('\n')).toHaveLength(2);
    expect(await adapter.getTask(id)).toMatchObject({ version: '9.0.0', production: { version } });

    // People who only run tasks don't notice the update.
    expect(await readOnly.getTask(id)).toMatchObject({
      status: 'ACTIVE',
      environment: 'production',
      version,
      folder: production,
      issues: before.issues,
    });
  });

  it('depends on a framework that keeps what is live apart from an update', async () => {
    const id = 'low-stock-alert';
    const register = (payload: object) =>
      run({
        title: '',
        effect: '',
        script: 'register-task.js',
        args: [],
        payload: { task_id: id, ...payload },
      });
    const cancel = () => run({ title: '', effect: '', script: 'cancel-update.js', args: [id] });
    const entry = async () => {
      const file = path.join(sample.brainPath, 'task-registry/task-catalog.yaml');
      return parseCatalog(await readFile(file, 'utf8')).entries.get(id);
    };
    const before = await entry();
    const live = { status: 'ACTIVE', version: '1.0.0', location: `Production/${id}` };
    expect(before?.production).toEqual(live);
    expect((await cancel()).output).toContain('no update in progress');

    // An update changes the entry, but not what it says about production.
    await register({ status: 'DRAFT', version: '2.0.0', owner: 'Someone else' });
    expect(await entry()).toMatchObject({
      status: 'DRAFT',
      version: '2.0.0',
      environment: 'test',
      production: live,
    });
    expect((await register({ status: 'ACTIVE' })).output).toContain('only by deploying');
    expect((await register({ production: { ...live, version: '2.0.0' } })).succeeded).toBe(false);
    expect((await entry())?.production).toEqual(live);

    expect((await cancel()).succeeded).toBe(true);
    expect(await entry()).toEqual(before);

    // A deploy records the version that it copied.
    await register({ status: 'VALIDATED' });
    const definition = path.join(sample.libraryPath, 'Test', id, 'task-definition.md');
    const text = await readFile(definition, 'utf8');
    await writeFile(definition, text.replace(/(\*\*VERSION\*\*: ).*/, '$11.1'));
    const manifest = path.join(sample.libraryPath, 'Test', id, 'manifest.yaml');
    const libraries = await readFile(manifest, 'utf8');
    await writeFile(manifest, libraries.replace('utils/csv-summary', 'clients/log-writer_v1.0.0'));
    await run({ title: '', effect: '', script: 'deploy-task.js', args: [id] });
    expect(await entry()).toMatchObject({
      status: 'ACTIVE',
      version: '1.1.0',
      production: { ...live, version: '1.1.0' },
    });

    // Retiring a task in the middle of an update retires the live version.
    await register({ status: 'DRAFT', version: '3.0.0' });
    await register({ status: 'DEPRECATED' });
    expect(await entry()).toMatchObject({
      status: 'DEPRECATED',
      version: '1.1.0',
      location: `Production/${id}`,
      production: { status: 'DEPRECATED', version: '1.1.0' },
    });
  });

  it('depends on a framework that adds what is live to an older catalog', async () => {
    const file = path.join(sample.brainPath, 'task-registry/task-catalog.yaml');
    const older = (await readFile(file, 'utf8')).replace(/^ {4}production:\n(?: {6}.*\n)+/gm, '');
    expect(older).not.toContain('production:\n');
    await writeFile(file, older);
    expect((await adapter.getTask('daily-sales-summary')).issues).toEqual([]);
    // Also if the update started before there was a record.
    const midUpdate = older.replace(
      /( {2}daily-sales-summary:\n[^]*?status: )ACTIVE([^]*?environment: )production/,
      '$1DRAFT$2test',
    );
    expect(midUpdate).not.toBe(older);
    await writeFile(file, midUpdate);
    expect((await run(await actions.cancelUpdate('daily-sales-summary'))).succeeded).toBe(true);
    expect((await adapter.getTask('daily-sales-summary')).status).toBe('ACTIVE');

    await writeFile(file, older);
    await advance('daily-sales-summary', 'DRAFT');
    const { entries } = parseCatalog(await readFile(file, 'utf8'));
    expect(entries.get('daily-sales-summary')?.production).toEqual({
      status: 'ACTIVE',
      version: '1.0.0',
      location: 'Production/daily-sales-summary',
    });
  });

  it('cancels an update in any status, but nothing else', async () => {
    const id = 'daily-sales-summary';
    await expect(actions.cancelUpdate(id)).rejects.toThrow('no update to cancel');
    await expect(actions.cancelUpdate('weekly-returns-report')).rejects.toThrow('no update');
    await expect(actions.cancelUpdate('legacy-order-export')).rejects.toThrow('no update');

    const before = await adapter.getTask(id);
    const script = path.join(sample.brainPath, 'scripts/cancel-update.js');
    for (const steps of [['DRAFT'], ['DRAFT', 'IN_DEVELOPMENT', 'VALIDATED']]) {
      for (const status of steps) await advance(id, status);
      const action = await actions.cancelUpdate(id);
      expect(action).toMatchObject({ script: 'cancel-update.js', args: [id] });
      expect(action.effect).toContain('Version 1.0.0 stays in production');
      expect((await run(action)).succeeded).toBe(true);
      expect(await adapter.getTask(id)).toEqual(before);
    }

    // Older versions of the framework don't have the script.
    await advance(id, 'DRAFT');
    await rm(script);
    await expect(actions.cancelUpdate(id)).rejects.toThrow('can’t cancel updates yet');
  });

  it('stops after the first call of a script fails', async () => {
    const record = await run({
      title: '',
      effect: '',
      script: 'register-task.js',
      args: [],
      payload: { task_id: 'customer-feedback-digest', status: 'NONSENSE' },
      nextPayload: { task_id: 'customer-feedback-digest', status: 'IN_DEVELOPMENT' },
    });
    expect(record.succeeded).toBe(false);
    expect((await adapter.getTask('customer-feedback-digest')).status).toBe('DRAFT');
  });

  it('can’t update a task without a copy in Test', async () => {
    await rm(path.join(sample.libraryPath, 'Test/low-stock-alert'), { recursive: true });
    await expect(actions.advance('low-stock-alert', 'DRAFT')).rejects.toThrow('no copy');
    await access(path.join(sample.libraryPath, 'Production/low-stock-alert/run.js'));
  });

  it('registers what Claude wrote as a draft, even with gaps', async () => {
    const task = { id: 'stock-count', name: 'Stock Count' };
    expect(await actions.checkNewTask(task)).toEqual(task);
    await expect(actions.registerDraft(task)).rejects.toThrow('Write task-definition.md');
    const folder = path.join(sample.libraryPath, 'Test/stock-count');
    await cp(path.join(sample.libraryPath, 'Test/customer-feedback-digest'), folder, {
      recursive: true,
    });
    const definition = path.join(folder, 'task-definition.md');
    const text = (await readFile(definition, 'utf8'))
      .replace(/(\*\*OWNER\*\*: ).*/, '$1TODO: who owns it?')
      .replace(/(\*\*STATUS\*\*: ).*/, '$1VALIDATED');
    await writeFile(definition, text);
    expect((await run(await actions.registerDraft(task))).succeeded).toBe(true);
    const created = await adapter.getTask(task.id);
    expect(created).toMatchObject({ name: 'Stock Count', status: 'DRAFT', inCatalog: true });
    expect(created.nextStep?.blockedBy).toContain('Owner, Output format');

    // Later answers show at once. The catalog follows when the user approves the definition.
    const readEntry = async () =>
      parseCatalog(await readFile(path.join(sample.brainPath, CATALOG_FILE), 'utf8')).entries.get(
        task.id,
      );
    const answered = text
      .replace(/(\*\*OWNER\*\*: ).*/, '$1Miguel')
      .replace(/(\*\*TRIGGER\*\*: ).*/, '$1EVENT')
      .replace(/(\*\*STATUS\*\*: ).*/, '$1DRAFT')
      .replaceAll('TODO: ', '');
    await writeFile(definition, answered);
    expect(await adapter.getTask(task.id)).toMatchObject({ owner: 'Miguel', trigger: 'EVENT' });
    expect((await readEntry())?.owner).toContain('TODO');
    expect(await advance(task.id, 'IN_DEVELOPMENT')).toMatchObject({ succeeded: true });
    expect(await readEntry()).toMatchObject({
      owner: 'Miguel',
      trigger: 'EVENT',
      status: 'IN_DEVELOPMENT',
    });
    await expect(actions.registerDraft(task)).rejects.toThrow('already in the catalog');
    await expect(actions.checkNewTask(task)).rejects.toThrow('already a task');
    await expect(actions.checkNewTask({ id: '../x', name: ' ' })).rejects.toThrow('lowercase');
  });

  it('offers only the next step, and explains what blocks it', async () => {
    await expect(actions.advance('customer-feedback-digest', 'ACTIVE')).rejects.toThrow('changed');
    await expect(actions.advance('legacy-order-export', 'ACTIVE')).rejects.toThrow('changed');
    await expect(actions.advance('discount-code-importer', 'IN_DEVELOPMENT')).rejects.toThrow(
      'changed',
    );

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
    const update = { title: '', effect: '', script: 'register-task.js', args: [] };
    const approve = await run({ ...update, payload: { task_id: id, status: 'APPROVED' } });
    expect(approve.output).toContain('Updated STATUS in:');
    expect(await readFile(file, 'utf8')).toBe(
      original.replace('**STATUS**: DRAFT', '**STATUS**: APPROVED'),
    );

    // Other changes to the catalog leave the definition alone.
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
      nextStep: { status: 'IN_DEVELOPMENT', blockedBy: 'The task’s folder is missing.' },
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
