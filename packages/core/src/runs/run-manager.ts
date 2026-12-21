import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import type { Environment, RunOutput } from '../adapter/types';

/** How long a stopped task gets to finish by itself before it is forced to end. */
const STOP_GRACE_MS = 5000;
/** How long to wait for the last output after the task's process has ended. */
const LAST_OUTPUT_MS = 1000;
const OUTPUT_NOTICE_MS = 200;
const MAX_OUTPUT = 200_000;
const MAX_RECORDS = 500;

const recordSchema = z.object({
  id: z.string().min(1),
  libraryPath: z.string(),
  taskId: z.string(),
  taskName: z.string(),
  environment: z.enum(['test', 'production']),
  pid: z.number().optional(),
  startedAt: z.string(),
  endedAt: z.string().optional(),
  /** Absent if a signal ended the process, or if it couldn't start. */
  exitCode: z.number().optional(),
  stoppedByUser: z.boolean().default(false),
  /** Why the process couldn't start. */
  startError: z.string().optional(),
  outputTruncated: z.boolean().default(false),
});

type StoredRun = z.infer<typeof recordSchema>;

/** The app's own record of a run that it started. The task's log file is separate. */
export interface ConsoleRun extends StoredRun {
  /** The app has the process under control and it hasn't ended. */
  isAlive: boolean;
}

export interface StartRunOptions {
  libraryPath: string;
  taskId: string;
  taskName: string;
  environment: Environment;
  /** The folder with run.js. */
  folder: string;
  nodePath: string;
  env?: NodeJS.ProcessEnv;
}

export interface RunManagerEvents {
  /** A run started or ended. */
  onChange?: (run: ConsoleRun) => void;
  /** A run printed something. Called at most a few times per second. */
  onOutput?: (runId: string) => void;
}

interface LiveRun {
  child: ChildProcess;
  output: string;
  truncated: boolean;
  finished: Promise<void>;
  notice?: NodeJS.Timeout;
}

/** Variables for a child process: the user's own, without the ones that belong to this app. */
export function childEnvironment(env: NodeJS.ProcessEnv, nodePath: string): NodeJS.ProcessEnv {
  const result = Object.fromEntries(
    Object.entries(env).filter(([name]) => !name.toUpperCase().startsWith('ELECTRON_')),
  );
  // An app opened from Finder has a short PATH, so make sure that tasks can find node and npm.
  const name = Object.keys(result).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  result[name] = [path.dirname(nodePath), result[name]].filter(Boolean).join(path.delimiter);
  return result;
}

/** Ends a process and everything it started. */
function killTree(pid: number, signal: 'SIGTERM' | 'SIGKILL'): void {
  if (process.platform === 'win32') {
    // Windows has no polite request for a program without a window, so this always forces it.
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    }).on('error', () => undefined);
    return;
  }
  try {
    // Each task leads its own process group; a negative ID means the whole group.
    process.kill(-pid, signal);
  } catch {
    // Every process in the group has already ended.
  }
}

/** Starts and stops tasks, and remembers the runs that it started. */
export class RunManager {
  readonly #records = new Map<string, StoredRun>();
  readonly #live = new Map<string, LiveRun>();

  private constructor(
    private readonly folder: string,
    private readonly events: RunManagerEvents,
  ) {}

  /** Opens the manager with the records of earlier runs in `folder`. */
  static async open(folder: string, events: RunManagerEvents = {}): Promise<RunManager> {
    const manager = new RunManager(folder, events);
    await mkdir(folder, { recursive: true });
    const names = (await readdir(folder)).filter((name) => name.endsWith('.json'));
    const records = await Promise.all(
      names.map(async (name) => {
        try {
          return recordSchema.parse(JSON.parse(await readFile(path.join(folder, name), 'utf8')));
        } catch {
          // Only the app's notes about one run are lost; the task's own log still exists.
          return undefined;
        }
      }),
    );
    const sorted = records
      .filter((record) => record !== undefined)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    for (const record of sorted) manager.#records.set(record.id, record);
    await manager.#removeOldRecords();
    return manager;
  }

  get active(): ConsoleRun[] {
    return [...this.#live.keys()].flatMap((id) => this.get(id) ?? []);
  }

  get(id: string): ConsoleRun | undefined {
    const record = this.#records.get(id);
    return record && { ...record, isAlive: this.#live.has(id) };
  }

  /** Runs that this app started in one library, oldest first. */
  list(libraryPath: string): ConsoleRun[] {
    return [...this.#records.values()]
      .filter((record) => record.libraryPath === libraryPath)
      .map((record) => ({ ...record, isAlive: this.#live.has(record.id) }));
  }

  /** Starts a task. Throws if this app is already running it in the same environment. */
  start(options: StartRunOptions): ConsoleRun {
    const { libraryPath, taskId, taskName, environment, folder, nodePath } = options;
    const isSame = (run: ConsoleRun) =>
      run.libraryPath === libraryPath && run.taskId === taskId && run.environment === environment;
    if (this.active.some(isSame)) throw new Error('This task is already running.');

    const id = randomUUID();
    const startedAt = new Date().toISOString();
    const child = spawn(nodePath, ['run.js'], {
      cwd: folder,
      env: childEnvironment(options.env ?? process.env, nodePath),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      // Gives the task its own process group, so that Stop also ends what the task started.
      detached: process.platform !== 'win32',
    });
    const live: LiveRun = { child, output: '', truncated: false, finished: Promise.resolve() };
    for (const stream of [child.stdout, child.stderr]) {
      stream?.setEncoding('utf8').on('data', (text: string) => this.#addOutput(id, live, text));
    }
    const record: StoredRun = {
      id,
      libraryPath,
      taskId,
      taskName,
      environment,
      startedAt,
      stoppedByUser: false,
      outputTruncated: false,
      ...(child.pid !== undefined && { pid: child.pid }),
    };
    this.#records.set(id, record);
    this.#live.set(id, live);
    live.finished = this.#finish(id, live);
    // If this fails, the run still works; it is only forgotten when the app closes.
    void this.#save(id).catch(() => undefined);

    const run = { ...record, isAlive: true };
    this.events.onChange?.(run);
    return run;
  }

  /** Stops a run and waits until it has ended. Does nothing if it isn't running. */
  async stop(id: string): Promise<void> {
    const live = this.#live.get(id);
    const record = this.#records.get(id);
    if (!live || !record) return;
    this.#records.set(id, { ...record, stoppedByUser: true });
    const { pid } = live.child;
    if (pid !== undefined) {
      killTree(pid, 'SIGTERM');
      const force = setTimeout(() => killTree(pid, 'SIGKILL'), STOP_GRACE_MS);
      await live.finished;
      clearTimeout(force);
      // The task itself has ended, but something that it started may have ignored the request.
      if (process.platform !== 'win32') killTree(pid, 'SIGKILL');
    }
    await live.finished;
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.#live.keys()].map((id) => this.stop(id)));
  }

  /** What a run printed. Long output keeps only its end. */
  async output(id: string): Promise<RunOutput> {
    const live = this.#live.get(id);
    if (live) return { text: stripVTControlCharacters(live.output), truncated: live.truncated };
    // Look the ID up first, because it becomes part of a file name.
    const record = this.#records.get(id);
    if (!record) throw new Error('This run was not started by the app.');
    const text = await readFile(this.#file(id, 'log'), 'utf8').catch(() => '');
    return { text, truncated: record.outputTruncated };
  }

  #file(id: string, extension: 'json' | 'log'): string {
    return path.join(this.folder, `${id}.${extension}`);
  }

  async #save(id: string): Promise<void> {
    await writeFile(this.#file(id, 'json'), `${JSON.stringify(this.#records.get(id), null, 2)}\n`);
  }

  #addOutput(id: string, live: LiveRun, text: string): void {
    live.output += text;
    if (live.output.length > MAX_OUTPUT) {
      live.output = live.output.slice(-MAX_OUTPUT);
      live.truncated = true;
    }
    live.notice ??= setTimeout(() => {
      delete live.notice;
      this.events.onOutput?.(id);
    }, OUTPUT_NOTICE_MS);
  }

  /** Waits for the process to end, then records the result. */
  async #finish(id: string, live: LiveRun): Promise<void> {
    const { child } = live;
    const result = await new Promise<Pick<StoredRun, 'exitCode' | 'startError'>>((resolve) => {
      child.once('error', (error) => {
        // Also emitted for a failed kill, which doesn't mean that the process has ended.
        if (child.pid === undefined) resolve({ startError: error.message });
      });
      child.once('exit', (code) => {
        const done = () => resolve(code === null ? {} : { exitCode: code });
        // "close" follows the last output, but never comes if a leftover process keeps it open.
        const timer = setTimeout(done, LAST_OUTPUT_MS);
        child.once('close', () => {
          clearTimeout(timer);
          done();
        });
      });
    });
    child.stdout?.destroy();
    child.stderr?.destroy();
    clearTimeout(live.notice);

    const record = this.#records.get(id);
    if (!record) return;
    this.#records.set(id, {
      ...record,
      ...result,
      endedAt: new Date().toISOString(),
      outputTruncated: live.truncated,
    });
    await Promise.all([
      this.#save(id),
      writeFile(this.#file(id, 'log'), stripVTControlCharacters(live.output)),
    ]).catch(() => undefined);
    this.#live.delete(id);
    const run = this.get(id);
    if (run) this.events.onChange?.(run);
  }

  async #removeOldRecords(): Promise<void> {
    const old = [...this.#records.keys()].slice(0, -MAX_RECORDS);
    for (const id of old) {
      this.#records.delete(id);
      await rm(this.#file(id, 'json'), { force: true });
      await rm(this.#file(id, 'log'), { force: true });
    }
  }
}
