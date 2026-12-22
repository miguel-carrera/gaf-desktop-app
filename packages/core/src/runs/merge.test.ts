import { expect, it } from 'vitest';
import type { RunRecord, RunStatus } from '../adapter/types';
import { findUnfinishedRun, mergeRuns } from './merge';
import type { ConsoleRun } from './run-manager';

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString();

const log = (id: string, minute: number, status: RunStatus): RunRecord => ({
  id,
  taskId: 'task',
  taskName: 'Task',
  agentId: 'agent',
  environment: 'test',
  status,
  startedAt: at(minute),
  file: `/${id}.json`,
});

const run = (values: Partial<ConsoleRun>): ConsoleRun => ({
  id: 'run',
  libraryPath: '/library',
  taskId: 'task',
  taskName: 'Task',
  environment: 'test',
  startedAt: at(10),
  endedAt: at(20),
  stoppedByUser: false,
  outputTruncated: false,
  parameters: [],
  isAlive: false,
  ...values,
});

const statusOf = (values: Partial<ConsoleRun>, logs: RunRecord[] = []) =>
  mergeRuns(logs, [run(values)]).find(({ id }) => id === 'run')?.status;

it('matches a log only to the run that was active when it was written', () => {
  const logs = [
    log('later', 30, 'unconfirmed'),
    log('during', 11, 'success'),
    log('before', 5, 'failed'),
  ];
  const merged = mergeRuns(logs, [run({ exitCode: 0 })]);
  expect(merged.map(({ id, status }) => [id, status])).toEqual([
    ['later', 'unconfirmed'],
    ['run', 'success'],
    ['before', 'failed'],
  ]);
});

it('works out the status of an unfinished log from the process', () => {
  const logs = [log('a', 11, 'unconfirmed')];
  expect(statusOf({}, logs)).toBe('interrupted');
  const open = run({});
  delete open.endedAt;
  expect(mergeRuns(logs, [{ ...open, isAlive: true }])[0]?.status).toBe('running');
  // The app closed unexpectedly, so nobody knows how the run ended.
  expect(mergeRuns(logs, [open])[0]?.status).toBe('unconfirmed');
});

it('shows a run that wrote no log', () => {
  expect(statusOf({ exitCode: 0 })).toBe('success');
  expect(statusOf({ exitCode: 1 })).toBe('failed');
  expect(statusOf({ startError: 'no node' })).toBe('failed');
  expect(statusOf({})).toBe('interrupted');
  expect(statusOf({ stoppedByUser: true, exitCode: 1 })).toBe('interrupted');
});

it('warns about a run that may still be alive elsewhere', () => {
  const old = log('old', 1, 'possibly-interrupted');
  expect(findUnfinishedRun([log('b', 2, 'success'), log('a', 1, 'unconfirmed')])?.id).toBe('a');
  expect(findUnfinishedRun([old])?.id).toBe('old');
  expect(findUnfinishedRun([log('b', 2, 'success'), old])).toBeUndefined();
});
