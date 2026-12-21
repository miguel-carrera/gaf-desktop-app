import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
    api: Object.keys((window as unknown as { gaf: object }).gaf),
  }));
  expect(globals).toEqual({ require: false, process: false, api: ['getAppInfo', 'getConfig'] });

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
