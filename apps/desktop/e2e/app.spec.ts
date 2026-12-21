import type { GafApi } from '@gaf/console-core/ipc';
import { appendFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';

let app: ElectronApplication;
let userData: string;

async function launch() {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        entry[0] !== 'ELECTRON_RENDERER_URL' &&
        entry[0] !== 'ELECTRON_RUN_AS_NODE',
    ),
  );
  app = await electron.launch({
    args: ['.', `--user-data-dir=${userData}`],
    cwd: path.resolve(import.meta.dirname, '..'),
    env,
  });
}

// Each test gets its own data folder, so tests never touch the user's real settings.
test.beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'gaf-e2e-'));
  await launch();
});

test.afterEach(async () => {
  await app.close();
  await rm(userData, { recursive: true, force: true, maxRetries: 5 });
});

test('opens the window and completes an IPC round trip', async () => {
  const page = await app.firstWindow();
  const electronVersion = await app.evaluate(() => process.versions.electron);

  await expect(page.getByRole('heading', { name: 'GAF Console' })).toBeVisible();
  await expect(page.getByTestId('electron-version')).toHaveText(electronVersion);
});

test('keeps the UI isolated from Node and remote content', async () => {
  const page = await app.firstWindow();
  await page.waitForLoadState();

  const globals = await page.evaluate(() => ({
    require: 'require' in window,
    process: 'process' in window,
    ipcRenderer: 'ipcRenderer' in (window as unknown as { gaf: object }).gaf,
  }));
  expect(globals).toEqual({ require: false, process: false, ipcRenderer: false });

  const inlineScriptRan = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.inlineScriptRan = true';
    document.head.append(script);
    return 'inlineScriptRan' in window;
  });
  expect(inlineScriptRan).toBe(false);

  await page.evaluate(() => {
    window.open('https://example.com');
    window.location.href = 'https://example.com';
  });
  await page.waitForTimeout(500);
  expect(app.windows()).toHaveLength(1);
  expect(page.url()).toBe('app://console/index.html');
});

test('starts read-only and switches to developer mode through the config file', async () => {
  const file = path.join(userData, 'config.json');
  await expect((await app.firstWindow()).getByText('Read-only mode')).toBeVisible();
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ mode: 'readonly' });

  await app.close();
  await writeFile(file, JSON.stringify({ mode: 'developer' }));
  await launch();
  await expect((await app.firstWindow()).getByText('Developer mode')).toBeVisible();
});

test('reads a workspace, reports changes, and remembers it after a restart', async () => {
  const root = path.join(userData, 'sample');
  await cp(path.resolve(import.meta.dirname, '../../../sample-workspace'), root, {
    recursive: true,
  });
  const brainPath = path.join(root, 'gaf-core-knowledge');
  const libraryPath = path.join(root, 'gaf-automations-library');
  type AppWindow = { gaf: GafApi; changes: string[] };

  let page = await app.firstWindow();
  await page.waitForLoadState();
  const summary = await page.evaluate(
    async (workspace) => {
      const { gaf } = window as unknown as AppWindow;
      const errorWithoutWorkspace = await gaf.listTasks().catch(String);
      await gaf.addWorkspace(workspace);
      (window as unknown as AppWindow).changes = [];
      gaf.onWorkspaceChanged((kinds) => (window as unknown as AppWindow).changes.push(...kinds));
      const { tasks } = await gaf.listTasks();
      return {
        errorWithoutWorkspace,
        tasks: tasks.length,
        issues: tasks.flatMap((task) => task.issues).length,
        runs: (await gaf.listRuns({ environment: 'test' })).length,
        node: (await gaf.getNode()).supported,
      };
    },
    { name: 'Sample', brainPath, libraryPath },
  );
  expect(summary.errorWithoutWorkspace).toContain('No workspace is open');
  expect(summary).toMatchObject({
    tasks: 10,
    issues: 4,
    runs: 6,
    node: true,
  });

  await expect(async () => {
    await appendFile(path.join(brainPath, 'task-registry/task-catalog.yaml'), '\n');
    await page.waitForTimeout(400);
    const changes = await page.evaluate(() => (window as unknown as AppWindow).changes);
    expect(changes).toContain('tasks');
  }).toPass({ timeout: 10_000 });

  await app.close();
  await launch();
  page = await app.firstWindow();
  await page.waitForLoadState();
  const task = await page.evaluate(() =>
    (window as unknown as AppWindow).gaf.getTask('daily-sales-summary'),
  );
  expect(task.name).toBe('Daily Sales Summary');
});
