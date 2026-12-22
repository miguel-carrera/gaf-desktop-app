import { appendFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeKind, TaskList } from '../adapter/types';
import { copySample, SAMPLE_NOW, sampleWorkspace } from '../testing/sample';
import { BaseAdapter } from './base-adapter';

function find({ tasks }: TaskList, id: string) {
  const task = tasks.find((candidate) => candidate.id === id);
  if (!task) throw new Error(`Not listed: ${id}`);
  return task;
}

describe('the sample workspace', () => {
  const adapter = new BaseAdapter(sampleWorkspace, () => SAMPLE_NOW);

  it('lists every task with its status', async () => {
    const { tasks } = await adapter.listTasks();
    expect(Object.fromEntries(tasks.map((task) => [task.id, task.status]))).toEqual({
      'customer-feedback-digest': 'DRAFT',
      'shipping-label-batch': 'APPROVED',
      'invoice-file-renamer': 'IN_DEVELOPMENT',
      'weekly-returns-report': 'VALIDATED',
      'daily-sales-summary': 'ACTIVE',
      'legacy-order-export': 'DEPRECATED',
      'supplier-price-check': 'APPROVED',
      'low-stock-alert': 'ACTIVE',
      'newsletter-list-cleanup': 'IN_DEVELOPMENT',
      'discount-code-importer': 'DRAFT',
    });
  });

  it('reports exactly the four deliberate mistakes', async () => {
    const { tasks, issues } = await adapter.listTasks();
    expect(issues).toEqual([]);
    expect(tasks.flatMap((task) => task.issues.map(({ code }) => [task.id, code]))).toEqual([
      ['supplier-price-check', 'status-mismatch'],
      ['low-stock-alert', 'unpublished-library'],
      ['newsletter-list-cleanup', 'missing-folder'],
      ['discount-code-importer', 'not-in-catalog'],
    ]);
  });

  it('describes a cataloged task, with runs from its own environment', async () => {
    expect(find(await adapter.listTasks(), 'daily-sales-summary')).toMatchObject({
      name: 'Daily Sales Summary',
      version: '1.0.0',
      environment: 'production',
      complexityTier: 'MID_COMPLEX',
      owner: 'Sales',
      trigger: 'SCHEDULE',
      location: 'Production/daily-sales-summary',
      inCatalog: true,
      runCounts: { success: 11, failed: 2 },
      lastRun: { status: 'unconfirmed', startedAt: '2026-12-21T11:55:00.000Z' },
    });
  });

  it('describes a task that is not in the catalog from its own files', async () => {
    expect(find(await adapter.listTasks(), 'discount-code-importer')).toMatchObject({
      name: 'Discount Code Importer',
      owner: 'Marketing',
      environment: 'test',
      inCatalog: false,
    });
  });

  it('returns the documents, manifest, and files of a task', async () => {
    const task = await adapter.getTask('low-stock-alert');
    expect(task.definition).toContain('# low-stock-alert: Low Stock Alert');
    expect(task.automationDoc).toContain('OBJECTIVE');
    expect(task.manifest?.sharedDependencies.map(({ folder }) => folder)).toEqual([
      'clients/log-writer_v1.0.0',
      'utils/csv-summary',
    ]);
    expect(task.files).toEqual([
      'automation-doc.md',
      'manifest.yaml',
      'package.json',
      'run.js',
      'scripts/low-stock-alert-main.js',
      'task-definition.md',
    ]);
  });

  it('still returns a task whose folder is missing, and rejects an unknown one', async () => {
    expect((await adapter.getTask('newsletter-list-cleanup')).files).toEqual([]);
    await expect(adapter.getTask('nope')).rejects.toThrow('Task not found: nope');
  });

  it('never shows an unfinished run as confirmed running', async () => {
    const runs = await adapter.listRuns();
    expect(runs).toHaveLength(35);
    const unfinished = runs.filter((run) => !['success', 'failed'].includes(run.status));
    expect(unfinished.map(({ taskId, status }) => [taskId, status])).toEqual([
      ['daily-sales-summary', 'unconfirmed'],
      ['low-stock-alert', 'possibly-interrupted'],
    ]);
  });

  it('filters runs, newest first', async () => {
    const [run, ...rest] = await adapter.listRuns({
      taskId: 'weekly-returns-report',
      environment: 'test',
      limit: 1,
    });
    expect(rest).toEqual([]);
    expect(run).toMatchObject({ startedAt: '2026-12-15T09:00:00.000Z', durationMs: 30_000 });
    const failed = (await adapter.listRuns()).find(({ status }) => status === 'failed');
    expect(failed?.errorMessage).toBe('Input file not found: invoices.csv');
  });

  it('reads the registry', async () => {
    const registry = await adapter.getRegistry();
    expect(registry.issues).toEqual([]);
    expect(registry.storageNodes.map(({ id }) => id)).toContain('local_files');
    expect(registry.entities).toHaveLength(6);
    expect(registry.allowedValues.map(({ values }) => values.length)).toEqual([6, 3, 4]);
    expect(registry.allowedValues[1]?.values[0]).toEqual({
      value: 'running',
      meaning: 'Task has started and is in progress.',
    });
  });
});

describe('damaged and changing workspaces', () => {
  let sample: Awaited<ReturnType<typeof copySample>>;
  let adapter: BaseAdapter;
  let catalog: string;
  let logs: string;

  beforeEach(async () => {
    sample = await copySample();
    adapter = new BaseAdapter(sample, () => SAMPLE_NOW);
    catalog = path.join(sample.brainPath, 'task-registry/task-catalog.yaml');
    logs = path.join(sample.libraryPath, 'logs/Production');
  });
  afterEach(() => sample.remove());

  const editCatalog = async (from: string | RegExp, to: string) => {
    const before = await readFile(catalog, 'utf8');
    const after = before.replace(from, to);
    expect(after).not.toBe(before);
    await writeFile(catalog, after);
  };
  const codes = async (id: string) =>
    find(await adapter.listTasks(), id).issues.map(({ code }) => code);

  it('explains a catalog that is missing, broken, or from another version', async () => {
    await editCatalog('version: "1.0"', 'version: "2.0"');
    await expect(adapter.listTasks()).rejects.toThrow('version 2.0');
    await writeFile(catalog, 'registered_tasks: [oops');
    await expect(adapter.listTasks()).rejects.toThrow('not valid YAML');
    await writeFile(catalog, '');
    await expect(adapter.listTasks()).rejects.toThrow("can't be read");
    await rm(catalog);
    await expect(adapter.listTasks()).rejects.toThrow('missing');
  });

  it('accepts an empty catalog and unquoted versions', async () => {
    await writeFile(catalog, 'version: 1.0\nregistered_tasks: {}\n');
    const { tasks } = await adapter.listTasks();
    expect(tasks.every((task) => !task.inCatalog)).toBe(true);
    // In both Test/ and Production/, but listed once.
    expect(tasks.filter(({ id }) => id === 'daily-sales-summary')).toHaveLength(1);
  });

  it('reports one bad catalog entry and keeps the others', async () => {
    await appendFile(catalog, '  half-written:\n    name: Half Written\n');
    const { tasks, issues } = await adapter.listTasks();
    expect(tasks).toHaveLength(10);
    expect(issues).toMatchObject([{ code: 'invalid-catalog-entry' }]);
    expect(issues[0]?.message).toContain('half-written');
  });

  it('reports an unknown status', async () => {
    await editCatalog('status: DRAFT', 'status: PAUSED');
    expect(await codes('customer-feedback-digest')).toEqual(['unknown-status', 'status-mismatch']);
  });

  it('reports a production version that differs from the catalog', async () => {
    await editCatalog(
      /(location: Production\/daily-sales-summary[^]*?production:\n.*\n\s+version: )1\.0\.0/,
      '$12.0.0',
    );
    expect(await codes('daily-sales-summary')).toEqual(['production-mismatch']);
    await rm(path.join(sample.libraryPath, 'Production/daily-sales-summary'), { recursive: true });
    expect(await codes('daily-sales-summary')).toEqual(['production-mismatch', 'missing-folder']);
  });

  it('does not read a location outside the library', async () => {
    await editCatalog('location: Test/customer-feedback-digest', 'location: ../../outside');
    expect(await codes('customer-feedback-digest')).toEqual(['missing-folder']);
    expect((await adapter.getTask('customer-feedback-digest')).files).toEqual([]);
  });

  it('reports missing and broken task files, and missing libraries', async () => {
    const folder = path.join(sample.libraryPath, 'Test/shipping-label-batch');
    const manifest = path.join(folder, 'manifest.yaml');
    const original = await readFile(manifest, 'utf8');

    await writeFile(manifest, original.replace('log-writer_v1.0.0', 'log-writer_v9.0.0'));
    expect(await codes('shipping-label-batch')).toEqual(['missing-library']);
    await writeFile(manifest, 'storage_dependencies: yes');
    expect(await codes('shipping-label-batch')).toEqual(['invalid-file']);
    await rm(manifest);
    await rm(path.join(folder, 'task-definition.md'));
    expect(await codes('shipping-label-batch')).toEqual(['missing-file', 'missing-file']);
  });

  it('reads definitions with Windows line endings', async () => {
    const file = path.join(sample.libraryPath, 'Test/shipping-label-batch/task-definition.md');
    await writeFile(file, (await readFile(file, 'utf8')).replace(/\r?\n/g, '\r\n'));
    expect(await codes('shipping-label-batch')).toEqual([]);
  });

  it('reports broken logs and keeps the others', async () => {
    await writeFile(path.join(logs, 'broken_1.json'), '{"task_id": ');
    await writeFile(path.join(logs, 'broken_2.json'), '{"task_id": "x", "status": "done"}');
    await writeFile(path.join(logs, 'notes.txt'), 'ignored');
    const { issues } = await adapter.listTasks();
    expect(issues.map(({ code }) => code)).toEqual(['invalid-log', 'invalid-log']);
    expect(await adapter.listRuns()).toHaveLength(35);
  });

  it('notices when an unfinished run finishes', async () => {
    const [before] = await adapter.listRuns({ taskId: 'daily-sales-summary', limit: 1 });
    const running = before?.file ?? '';
    const finished = running.replace('.json', '_failed.json');
    // Between the log-writer's rename and its rewrite, only the name has the final status.
    await rename(running, finished);
    const latest = async () => (await adapter.listRuns({ taskId: 'daily-sales-summary' }))[0];
    expect(await latest()).toMatchObject({ status: 'failed' });

    const log = JSON.parse(await readFile(finished, 'utf8')) as object;
    const completed_at = '2026-12-21T11:55:20.000Z';
    await writeFile(finished, JSON.stringify({ ...log, status: 'failed', completed_at }));
    expect(await latest()).toMatchObject({ status: 'failed', durationMs: 20_000 });
  });

  it('follows the log folders in the log-writer config, and works without one', async () => {
    const clients = path.join(sample.libraryPath, 'shared/clients');
    const other = path.join(sample.root, 'other-logs');
    await mkdir(other);
    await rename(logs, path.join(other, 'live'));
    const logsPath = { test: 'logs/Test', production: path.join(other, 'live') };
    await writeFile(
      path.join(clients, 'log-writer_v1.0.0/config.json'),
      JSON.stringify({ logsPath }),
    );
    expect(await adapter.listRuns()).toHaveLength(35);

    await rm(clients, { recursive: true });
    expect(await adapter.listRuns({ environment: 'production' })).toEqual([]);
    expect(await adapter.listRuns({ environment: 'test' })).toHaveLength(6);
  });

  it('reports a damaged registry file without hiding the others', async () => {
    await writeFile(path.join(sample.brainPath, 'storage-registry/storage-map.yaml'), '{');
    await rm(path.join(sample.brainPath, 'schemas/allowed-values.md'));
    const registry = await adapter.getRegistry();
    expect(registry.issues.map(({ code }) => code).sort()).toEqual([
      'invalid-file',
      'missing-file',
    ]);
    expect(registry.entities).toHaveLength(6);
  });

  it('reports changes on disk, and stops when asked', async () => {
    const seen = new Set<ChangeKind>();
    const stop = adapter.watch((kinds) => kinds.forEach((kind) => seen.add(kind)));
    const expectKind = async (kind: ChangeKind, change: () => Promise<void>) => {
      await vi.waitFor(
        async () => {
          // Repeats the change until the watcher has started.
          await change();
          await new Promise((resolve) => setTimeout(resolve, 400));
          expect(seen).toContain(kind);
        },
        { timeout: 8000 },
      );
    };
    await expectKind('registry', () =>
      appendFile(path.join(sample.brainPath, 'schemas/allowed-values.md'), '\n'),
    );
    seen.clear();
    await expectKind('tasks', () => appendFile(catalog, '\n'));
    await expectKind('runs', () => writeFile(path.join(logs, 'new.json'), String(Math.random())));

    await stop();
    seen.clear();
    await appendFile(catalog, '\n');
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(seen).toEqual(new Set());
  }, 30_000);
});
