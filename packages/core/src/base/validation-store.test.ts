import { appendFile, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { RunRecord } from '../adapter/types';
import type { ValidationCheck } from '../ipc/index';
import { checkTestRun, ValidationStore } from './validation-store';

let root: string;
let file: string;
const inTask = (name: string) => path.join(root, 'Test/report', name);
const stage = async (store: ValidationStore) => (await store.state(root, 'report')).stage;
const check = (result: ValidationCheck['result']): ValidationCheck => ({
  name: 'Secrets',
  result,
  evidence: 'Searched run.js',
});

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'gaf-validation-'));
  file = path.join(root, 'data/validations.json');
  await mkdir(inTask('node_modules'), { recursive: true });
  await writeFile(inTask('run.js'), 'code');
  await writeFile(inTask('task-definition.md'), '- **STATUS**: IN_DEVELOPMENT\nGoal');
});
afterEach(() => rm(root, { recursive: true, maxRetries: 5 }));

it('counts a report only for the exact files that were checked', async () => {
  const store = await ValidationStore.open(file);
  expect(await stage(store)).toBe('none');
  await expect(store.saveReport(root, 'report', [check('not-applicable')])).rejects.toThrow();
  await store.saveReport(root, 'report', [check('pass')]);
  expect(await stage(store)).toBe('passed');

  // The scripts change the status, and installing packages doesn't change the task.
  await writeFile(inTask('task-definition.md'), '- **STATUS**: VALIDATED\nGoal');
  await writeFile(inTask('node_modules/x.js'), 'x');
  await store.confirm(root, 'report');
  expect(await stage(store)).toBe('confirmed');
  // It's remembered after a restart, and for this workspace only.
  const reopened = await ValidationStore.open(file);
  expect(await stage(reopened)).toBe('confirmed');
  expect((await reopened.state('/other', 'report')).stage).toBe('none');

  await appendFile(inTask('run.js'), ' changed');
  expect(await stage(store)).toBe('outdated');
  await store.confirm(root, 'report');
  await writeFile(inTask('run.js'), 'code');
  expect(await stage(store)).toBe('confirmed');
  await writeFile(inTask('extra.js'), '');
  expect(await stage(store)).toBe('outdated');
});

it('never confirms a report with a failed check', async () => {
  const store = await ValidationStore.open(file);
  await store.saveReport(root, 'report', [check('pass'), check('fail')]);
  await store.confirm(root, 'report');
  expect(await stage(store)).toBe('failed');
  expect(JSON.parse(await readFile(file, 'utf8'))).toBeDefined();
});

it('knows whether the last run used the current code', async () => {
  const run = { startedAt: '2026-12-22T10:00:00Z', status: 'success' } as RunRecord;
  const setTime = (name: string, time: string) =>
    utimes(inTask(name), new Date(time), new Date(time));
  await setTime('run.js', '2026-12-22T09:00:00Z');
  expect(await checkTestRun(root, 'report', undefined)).toBe('none');
  // The definition is newer than the run, but it isn't code.
  expect(await checkTestRun(root, 'report', run)).toBe('success');
  expect(await checkTestRun(root, 'report', { ...run, status: 'interrupted' })).toBe('failed');
  expect(await checkTestRun(root, 'report', { ...run, status: 'running' })).toBe('unfinished');
  await setTime('run.js', '2026-12-22T11:00:00Z');
  expect(await checkTestRun(root, 'report', run)).toBe('outdated');
});
