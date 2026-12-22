import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseAdapter } from '../base/base-adapter';
import { copySample } from '../testing/sample';
import { RunManager, type ConsoleRun } from './run-manager';

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('RunManager', () => {
  let root: string;
  let manager: RunManager;
  const changes: ConsoleRun[] = [];
  const onOutput = vi.fn();
  const open = () =>
    RunManager.open(path.join(root, 'runs'), { onChange: (run) => changes.push(run), onOutput });

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'gaf-runs-'));
    changes.length = 0;
    manager = await open();
  });
  afterEach(async () => {
    await manager.stopAll();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });

  async function start(script: string, env?: NodeJS.ProcessEnv) {
    await writeFile(path.join(root, 'run.js'), script);
    return manager.start({
      libraryPath: '/library',
      taskId: 'task',
      taskName: 'Task',
      environment: 'test',
      folder: root,
      nodePath: process.execPath,
      ...(env && { env }),
    });
  }
  const ended = (id: string) =>
    vi.waitFor(() => expect(manager.get(id)?.isAlive).toBe(false), { timeout: 5000 });
  const printed = (id: string, text: string) =>
    vi.waitFor(async () => expect((await manager.output(id)).text).toContain(text), 5000);

  it('records output and the exit code, and remembers them after a restart', async () => {
    const { id } = await start(
      "console.log('\\x1b[32mHello\\x1b[0m'); console.error('Oops'); process.exitCode = 3;",
    );
    await ended(id);
    expect(changes.map((run) => run.isAlive)).toEqual([true, false]);

    manager = await open();
    expect(manager.get(id)).toMatchObject({ exitCode: 3, stoppedByUser: false, isAlive: false });
    const { text, truncated } = await manager.output(id);
    expect(text).toContain('Hello\n');
    expect(text).toContain('Oops\n');
    expect(truncated).toBe(false);
    await expect(manager.output('../../secret')).rejects.toThrow('not started by the app');
  });

  it('passes parameters on unchanged, and remembers them', async () => {
    await writeFile(
      path.join(root, 'run.js'),
      'console.log(JSON.stringify(process.argv.slice(2)))',
    );
    const parameters = [
      { name: 'period', label: 'Month', value: '08-2026', text: 'August' },
      { name: 'note', label: 'Note', value: 'a "b" $HOME; echo x & %PATH%' },
    ];
    const { id } = manager.start({
      libraryPath: '/library',
      taskId: 'task',
      taskName: 'Task',
      environment: 'test',
      folder: root,
      nodePath: process.execPath,
      parameters,
    });
    await ended(id);
    expect(JSON.parse((await manager.output(id)).text)).toEqual([
      '--period',
      '08-2026',
      '--note',
      'a "b" $HOME; echo x & %PATH%',
    ]);
    manager = await open();
    expect(manager.get(id)?.parameters).toEqual(parameters);
  });

  it('refuses a second run of the same task until the first ends', async () => {
    const { id } = await start("console.log('ready'); setInterval(() => {}, 1000);");
    await expect(start('')).rejects.toThrow('already running');
    await manager.stop(id);
    const second = await start('');
    await ended(second.id);
    expect(manager.list('/library')).toHaveLength(2);
    expect(manager.list('/other')).toEqual([]);
  });

  it('stops everything that the task started', async () => {
    const { id } = await start(`
      const child = require('node:child_process').spawn(
        process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
      console.log('child ' + child.pid + ';');
      setInterval(() => {}, 1000);`);
    await printed(id, ';');
    await vi.waitFor(() => expect(onOutput).toHaveBeenCalledWith(id));
    const childPid = Number(/child (\d+);/.exec((await manager.output(id)).text)?.[1]);
    expect(isAlive(childPid)).toBe(true);
    await manager.stop(id);
    expect(manager.get(id)).toMatchObject({ stoppedByUser: true, isAlive: false });
    await vi.waitFor(() => expect(isAlive(childPid)).toBe(false), 3000);
  });

  it.skipIf(process.platform === 'win32')(
    'lets a task finish cleanly, and forces one that refuses to stop',
    async () => {
      const polite = await start(`
        process.on('SIGTERM', () => { console.log('cleaned up'); process.exit(0); });
        console.log('ready'); setInterval(() => {}, 1000);`);
      await printed(polite.id, 'ready');
      await manager.stop(polite.id);
      expect((await manager.output(polite.id)).text).toContain('cleaned up');

      const stubborn = await start(`
        process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000);`);
      await printed(stubborn.id, 'ready');
      await manager.stop(stubborn.id);
      expect(manager.get(stubborn.id)?.isAlive).toBe(false);
    },
    15_000,
  );

  it('keeps only the end of long output', async () => {
    const { id } = await start("process.stdout.write('a'.repeat(300000) + 'the end');");
    await ended(id);
    const { text, truncated } = await manager.output(id);
    expect(text).toHaveLength(200_000);
    expect(text.endsWith('the end')).toBe(true);
    expect(truncated).toBe(true);
  });

  it('gives tasks the user’s variables, without the app’s own', async () => {
    const { id } = await start('console.log(JSON.stringify(process.env))', {
      ...process.env,
      PATH: '/usr/bin',
      Path: undefined,
      SHOP: 'x',
      ELECTRON_RUN_AS_NODE: '1',
    });
    await ended(id);
    const env = JSON.parse((await manager.output(id)).text) as Record<string, string>;
    expect(env['SHOP']).toBe('x');
    expect(env['ELECTRON_RUN_AS_NODE']).toBeUndefined();
    expect(env['PATH'] ?? env['Path']).toBe(
      [path.dirname(process.execPath), '/usr/bin'].join(path.delimiter),
    );
  });

  it('records a task that can’t be started', async () => {
    const { id } = manager.start({
      libraryPath: '/library',
      taskId: 'task',
      taskName: 'Task',
      environment: 'test',
      folder: root,
      nodePath: path.join(root, 'no-node'),
    });
    await ended(id);
    expect(manager.get(id)?.startError).toContain('ENOENT');
  });

  it('ignores a damaged record', async () => {
    await writeFile(path.join(root, 'runs', 'bad.json'), '{');
    expect((await open()).list('/library')).toEqual([]);
  });
});

describe('runs in a workspace', () => {
  it('combines the app’s runs with the logs that tasks write', async () => {
    const sample = await copySample();
    const manager = await RunManager.open(path.join(sample.root, 'runs'));
    const { libraryPath } = sample;
    const adapter = new BaseAdapter(sample, Date.now, () => manager.list(libraryPath));
    const latest = async (taskId: string, environment: 'test' | 'production') =>
      (await adapter.listRuns({ taskId, environment }))[0];
    const start = async (taskId: string, environment: 'test' | 'production') => {
      const task = await adapter.getTask(taskId);
      const folder = await adapter.getRunFolder(task, environment);
      const nodePath = process.execPath;
      return manager.start({
        libraryPath,
        taskId,
        taskName: task.name,
        environment,
        folder,
        nodePath,
      }).id;
    };
    try {
      const before = (await adapter.listRuns()).length;
      const [sales, invoice, returns] = await Promise.all([
        start('daily-sales-summary', 'production'),
        start('invoice-file-renamer', 'test'),
        start('weekly-returns-report', 'test'),
      ]);
      expect(await latest('weekly-returns-report', 'test')).toMatchObject({
        id: returns,
        status: 'running',
      });
      await vi.waitFor(
        async () => {
          expect(manager.active.map(({ id }) => id)).toEqual([returns]);
          expect(await latest('weekly-returns-report', 'test')).toHaveProperty('file');
        },
        { timeout: 5000 },
      );
      expect(await latest('daily-sales-summary', 'production')).toMatchObject({
        id: sales,
        status: 'success',
        agentId: 'sample-runner',
      });
      expect(await latest('invoice-file-renamer', 'test')).toMatchObject({
        id: invoice,
        status: 'failed',
        errorMessage: 'Input file not found: invoices.csv',
      });

      await manager.stop(returns);
      const stopped = await latest('weekly-returns-report', 'test');
      expect(stopped).toMatchObject({ id: returns, status: 'interrupted', stoppedByUser: true });
      // The app never edits the task's log.
      const log = await readFile(stopped?.file ?? '', 'utf8');
      expect(JSON.parse(log)).toMatchObject({ status: 'running' });
      // Each run is listed once, not once for the log and once for the app's record.
      expect(await adapter.listRuns()).toHaveLength(before + 3);
      expect((await readdir(path.join(sample.root, 'runs'))).length).toBe(6);
    } finally {
      await manager.stopAll();
      await sample.remove();
    }
  }, 20_000);

  it('knows where each task can run', async () => {
    const sample = await copySample();
    const adapter = new BaseAdapter(sample);
    const runnableIn = async (id: string) => (await adapter.getTask(id)).runnableIn;
    expect(await runnableIn('daily-sales-summary')).toEqual(['test', 'production']);
    expect(await runnableIn('weekly-returns-report')).toEqual(['test']);
    expect(await runnableIn('legacy-order-export')).toEqual([]);
    expect(await runnableIn('newsletter-list-cleanup')).toEqual([]);
    await sample.remove();
  });
});
