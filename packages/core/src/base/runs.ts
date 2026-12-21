import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { Environment, Issue, RunRecord } from '../adapter/types';
import { errorMessage, listFolder, readText } from './files';

const LOG_WRITER_FOLDER = 'shared/clients';
const PARALLEL_READS = 50;
const DEFAULT_LOG_FOLDERS = { test: 'logs/Test', production: 'logs/Production' };

/** After this long without a final status, a run is shown as possibly interrupted. */
export const INTERRUPTED_AFTER_MS = 24 * 60 * 60 * 1000;

const configSchema = z.object({
  logsPath: z.object({ test: z.string().min(1), production: z.string().min(1) }),
});

const isoDate = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid date');
const logSchema = z.object({
  task_id: z.string().min(1),
  task_name: z.string().nullish(),
  agent_id: z.string().nullish(),
  status: z.enum(['running', 'success', 'failed']),
  created_at: isoDate,
  completed_at: isoDate.nullish(),
  error_message: z.string().nullish(),
});

export interface LogFolder {
  environment: Environment;
  folder: string;
}

/** A log as stored, before deciding how to show an unfinished run. */
interface StoredRun extends Omit<RunRecord, 'status' | 'consoleRunId' | 'stoppedByUser'> {
  finalStatus?: 'success' | 'failed';
}

/**
 * Finds where logs are written. Each installed log-writer version has its own config.json, and
 * tasks may use different versions, so every configured folder is included.
 */
export async function findLogFolders(libraryPath: string): Promise<LogFolder[]> {
  const configs: { test: string; production: string }[] = [];
  const clients = path.join(libraryPath, LOG_WRITER_FOLDER);
  for (const entry of await listFolder(clients)) {
    if (!/^log-writer(_v\d+\.\d+\.\d+)?$/.test(entry.name)) continue;
    try {
      const content = await readText(path.join(clients, entry.name, 'config.json'));
      if (content) configs.push(configSchema.parse(JSON.parse(content)).logsPath);
    } catch {
      // That log-writer version can't write logs either, so there is nothing to read.
    }
  }
  if (configs.length === 0) configs.push(DEFAULT_LOG_FOLDERS);

  const folders = new Map<string, LogFolder>();
  for (const config of configs) {
    for (const environment of ['test', 'production'] as const) {
      const folder = path.resolve(libraryPath, config[environment]);
      // Paths such as Logs/Test and logs/Test can be the same folder.
      const key = await realpath(folder).catch(() => folder);
      if (!folders.has(key)) folders.set(key, { environment, folder });
    }
  }
  return [...folders.values()];
}

function parseLog(content: string, file: string, environment: Environment): StoredRun {
  const log = logSchema.parse(JSON.parse(content));
  // The log-writer renames the file before rewriting it, so the name can be ahead of the content.
  const fromName = /_(success|failed)\.json$/.exec(file)?.[1] as 'success' | 'failed' | undefined;
  const finalStatus = log.status === 'running' ? fromName : log.status;
  return {
    id: `${environment}/${path.basename(file)}`,
    taskId: log.task_id,
    taskName: log.task_name ?? log.task_id,
    agentId: log.agent_id ?? '',
    environment,
    startedAt: log.created_at,
    ...(log.completed_at && {
      endedAt: log.completed_at,
      durationMs: Math.max(0, Date.parse(log.completed_at) - Date.parse(log.created_at)),
    }),
    ...(log.error_message && { errorMessage: log.error_message }),
    file,
    ...(finalStatus && { finalStatus }),
  };
}

function toRunRecord({ finalStatus, ...run }: StoredRun, now: number): RunRecord {
  const isOld = now - Date.parse(run.startedAt) > INTERRUPTED_AFTER_MS;
  return { ...run, status: finalStatus ?? (isOld ? 'possibly-interrupted' : 'unconfirmed') };
}

/** Reads run logs. Finished logs never change, so each one is read from disk only once. */
export class RunLogReader {
  #finished = new Map<string, StoredRun>();

  constructor(private readonly libraryPath: string) {}

  /** Returns all runs, newest first. */
  async read(now: number): Promise<{ runs: RunRecord[]; issues: Issue[] }> {
    const found: { file: string; environment: Environment }[] = [];
    for (const { environment, folder } of await findLogFolders(this.libraryPath)) {
      for (const entry of await listFolder(folder)) {
        if (entry.isFile() && entry.name.endsWith('.json')) {
          found.push({ file: path.join(folder, entry.name), environment });
        }
      }
    }

    const finished = new Map<string, StoredRun>();
    const runs: RunRecord[] = [];
    const issues: Issue[] = [];
    const readOne = async ({ file, environment }: (typeof found)[number]) => {
      try {
        let run = this.#finished.get(file);
        if (!run) {
          const content = await readText(file);
          // The task finished and renamed the file after the folder was listed.
          if (content === undefined) return;
          run = parseLog(content, file, environment);
        }
        if (run.finalStatus && run.endedAt) finished.set(file, run);
        runs.push(toRunRecord(run, now));
      } catch (error) {
        const reason = error instanceof z.ZodError ? z.prettifyError(error) : errorMessage(error);
        issues.push({
          code: 'invalid-log',
          message: `The run log ${path.basename(file)} can't be read: ${reason}`,
          file: path.relative(this.libraryPath, file),
        });
      }
    };
    for (let i = 0; i < found.length; i += PARALLEL_READS) {
      await Promise.all(found.slice(i, i + PARALLEL_READS).map(readOne));
    }

    this.#finished = finished;
    runs.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    return { runs, issues };
  }
}
