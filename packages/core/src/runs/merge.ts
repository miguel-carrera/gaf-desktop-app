import type { RunRecord, RunStatus } from '../adapter/types';
import type { ConsoleRun } from './run-manager';

const isUnfinished = (status: RunStatus) =>
  status === 'unconfirmed' || status === 'possibly-interrupted';

/** The status of a run that wrote no log, judged by how its process ended. */
function statusWithoutLog(run: ConsoleRun): RunStatus {
  if (run.isAlive) return 'running';
  // The app closed before the run ended, so nobody knows the result.
  if (!run.endedAt) return 'unconfirmed';
  if (run.stoppedByUser) return 'interrupted';
  if (run.startError) return 'failed';
  if (run.exitCode === undefined) return 'interrupted';
  return run.exitCode === 0 ? 'success' : 'failed';
}

function withoutLog(run: ConsoleRun): RunRecord {
  const status = statusWithoutLog(run);
  const errorMessage =
    run.startError ??
    (status === 'failed' ? `The task ended with exit code ${run.exitCode}.` : undefined);
  return {
    id: run.id,
    taskId: run.taskId,
    taskName: run.taskName,
    agentId: '',
    environment: run.environment,
    status,
    startedAt: run.startedAt,
    ...times(run),
    ...(errorMessage && { errorMessage }),
    consoleRunId: run.id,
    stoppedByUser: run.stoppedByUser,
    parameters: run.parameters,
  };
}

const times = ({ startedAt, endedAt }: ConsoleRun) =>
  endedAt ? { endedAt, durationMs: Date.parse(endedAt) - Date.parse(startedAt) } : {};

/**
 * Combines run logs with what the app knows about the runs that it started: whether the process
 * is still alive, and how it ended. Logs don't name their process, so a log belongs to the run
 * of the same task that was active when the log was created. Returns the newest run first.
 */
export function mergeRuns(logs: RunRecord[], consoleRuns: ConsoleRun[]): RunRecord[] {
  if (consoleRuns.length === 0) return logs;
  const merged = new Map(logs.map((log) => [log.id, log]));
  const byTask = Map.groupBy(logs, (log) => `${log.environment}/${log.taskId}`);

  for (const run of consoleRuns) {
    const from = Date.parse(run.startedAt);
    const to = run.endedAt ? Date.parse(run.endedAt) : Infinity;
    // Logs are newest first, so the last match is the first log of the run.
    const log = byTask.get(`${run.environment}/${run.taskId}`)?.findLast((candidate) => {
      const time = Date.parse(candidate.startedAt);
      return merged.get(candidate.id) === candidate && time >= from && time <= to;
    });
    if (!log) {
      merged.set(run.id, withoutLog(run));
      continue;
    }

    let { status } = log;
    if (run.isAlive) status = 'running';
    else if (isUnfinished(status) && run.endedAt) status = 'interrupted';
    merged.set(log.id, {
      ...log,
      // The log's own ID changes when the run ends, because the file is renamed.
      id: run.id,
      status,
      ...(!log.endedAt && times(run)),
      consoleRunId: run.id,
      stoppedByUser: run.stoppedByUser,
      parameters: run.parameters,
    });
  }
  return [...merged.values()].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

/**
 * Finds a sign that a task may already be running outside the app. `runs` are the task's runs in
 * one environment, newest first. An old unfinished run only counts if nothing has run since.
 */
export function findUnfinishedRun(runs: RunRecord[]): RunRecord | undefined {
  return runs.find(
    ({ status }, index) =>
      status === 'unconfirmed' || (status === 'possibly-interrupted' && index === 0),
  );
}
