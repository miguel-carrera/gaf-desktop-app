import type { GafApi } from '@gaf/console-core/ipc';
import {
  access,
  appendFile,
  chmod,
  cp,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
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
  const version = await app.evaluate(({ app }) => app.getVersion());

  await expect(page.getByRole('heading', { name: 'Welcome to GAF Console' })).toBeVisible();
  await expect(page.getByText(`Version ${version}`)).toBeVisible();
});

test('creates a workspace only in developer mode, and leaves nothing behind if it fails', async () => {
  const create = async () => {
    const page = await app.firstWindow();
    await page.waitForLoadState();
    return page.evaluate(
      (parentPath) =>
        (window as unknown as { gaf: GafApi }).gaf
          .createWorkspace({ name: 'New shop', parentPath })
          .then(() => 'created', String),
      userData,
    );
  };
  expect(await create()).toContain('only available in developer mode');
  await app.close();

  await writeFile(path.join(userData, 'config.json'), '{ "mode": "developer" }');
  await launch();
  // Without a real download, which would make this test depend on GitHub.
  await app.evaluate(({ net }) => {
    net.fetch = () => Promise.resolve(new Response('', { status: 503 }));
  });
  expect(await create()).toContain('GitHub answered with 503');
  const left = (await readdir(userData)).filter((name) => name.includes('new-shop'));
  expect(left).toEqual([]);
});

test('adds a workspace and lists its tasks for each mode', async () => {
  const sample = path.resolve(import.meta.dirname, '../../../sample-workspace');
  // Stands in for the user in the system's folder picker, which tests can't operate.
  await app.evaluate(
    ({ dialog }, folders) => {
      dialog.showOpenDialog = () =>
        Promise.resolve({ canceled: false, filePaths: [folders.shift() ?? ''] });
    },
    [path.join(sample, 'gaf-core-knowledge'), path.join(sample, 'gaf-automations-library')],
  );

  let page = await app.firstWindow();
  await page.getByRole('textbox', { name: 'Name' }).fill('Sample shop');
  await page.getByRole('button', { name: 'Choose folder' }).first().click();
  await expect(page.getByText(path.join(sample, 'gaf-core-knowledge'))).toBeVisible();
  await page.getByRole('button', { name: 'Choose folder' }).last().click();
  await expect(page.getByText(path.join(sample, 'gaf-automations-library'))).toBeVisible();
  await page.getByRole('button', { name: 'Add workspace' }).click();

  const rows = page.locator('tbody tr');
  await expect(rows).toHaveText([/Daily Sales Summary/, /Legacy Order Export/, /Low Stock Alert/]);

  await app.close();
  await writeFile(path.join(userData, 'config.json'), JSON.stringify({ mode: 'developer' }));
  await launch();
  page = await app.firstWindow();
  await expect(page.locator('tbody tr')).toHaveCount(10);
  await page.getByRole('button', { name: 'Show details' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(4);

  await page.getByRole('button', { name: 'Low Stock Alert' }).click();
  await page.getByRole('tab', { name: 'Run history' }).click();
  await expect(page.getByText('Possibly interrupted')).toBeVisible();
  await page.getByRole('tab', { name: 'Documentation' }).click();
  await expect(page.locator('.markdown table')).toBeVisible();
  await page.getByRole('button', { name: 'Runs' }).click();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(35);
  await page.getByRole('button', { name: 'Lifecycle' }).click();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(10);
  await page.getByRole('button', { name: 'Tools' }).click();
  await expect(page.getByRole('region', { name: 'Node.js' })).toContainText('Ready');
  await expect(page.getByRole('region', { name: 'Python' })).toContainText('Optional');

  await page.getByRole('button', { name: 'Registry' }).click();
  await expect(page.getByRole('tab', { name: 'Data (6)' })).toBeVisible();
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

test('runs and stops tasks, in the background too', async () => {
  const root = path.join(userData, 'sample');
  await cp(path.resolve(import.meta.dirname, '../../../sample-workspace'), root, {
    recursive: true,
  });
  await app.close();
  await writeFile(path.join(userData, 'config.json'), JSON.stringify({ mode: 'developer' }));
  await launch();

  // Stands in for the system's dialogs and notifications, which tests can't see.
  await app.evaluate(({ dialog, Notification }) => {
    const seen = { questions: [] as string[], notifications: [] as Electron.Notification[] };
    Object.assign(globalThis, { seen, answer: 0 });
    dialog.showMessageBox = ((options: Electron.MessageBoxOptions) => {
      seen.questions.push(options.message);
      const response = (globalThis as unknown as { answer: number }).answer;
      return Promise.resolve({ response, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
    Notification.prototype.show = function (this: Electron.Notification) {
      seen.notifications.push(this);
    };
  });
  type Seen = { questions: string[]; notifications: Electron.Notification[] };
  const questions = () =>
    app.evaluate(() => (globalThis as unknown as { seen: Seen }).seen.questions);
  const answer = (response: number) =>
    app.evaluate((_, value) => void Object.assign(globalThis, { answer: value }), response);

  let page = await app.firstWindow();
  await page.waitForLoadState();
  await page.evaluate(
    (workspace) => (window as unknown as { gaf: GafApi }).gaf.addWorkspace(workspace),
    {
      name: 'Sample',
      brainPath: path.join(root, 'gaf-core-knowledge'),
      libraryPath: path.join(root, 'gaf-automations-library'),
    },
  );
  await page.reload();

  // Its last log has no result, so the app asks first.
  await page.getByRole('button', { name: 'Daily Sales Summary' }).click();
  await answer(1);
  await page.getByRole('button', { name: 'Run now' }).click();
  await expect.poll(questions).toEqual(['Daily Sales Summary may already be running']);
  await answer(0);
  await page.getByRole('button', { name: 'Run now' }).click();
  await expect(page.getByLabel('Output')).toContainText('Finished');
  await expect(page.locator('details[open]').getByText('Succeeded')).toBeVisible();

  // This task asks for its parameters first.
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Low Stock Alert' }).click();
  await page.getByRole('button', { name: 'Run in Test' }).click();
  const form = page.getByRole('form', { name: 'Run Low Stock Alert in Test' });
  await form.getByLabel('Products to report').selectOption('Out of stock');
  await form.getByLabel('Report date').fill('2026-08-31');
  await form.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByLabel('Output')).toContainText('products are out of stock');
  await expect(
    page.getByText('Products to report: Out of stock, Report date: 2026-08-31'),
  ).toBeVisible();

  // A failure sends a notification that leads to the run.
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Invoice File Renamer' }).click();
  // It isn't deployed, so it can only run in Test.
  await expect(page.getByRole('button', { name: 'Run in Test' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run now' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Run in Test' }).click();
  await expect(page.getByLabel('Output')).toContainText('Failed: Input file not found');
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  const notifications = () =>
    app.evaluate(() =>
      (globalThis as unknown as { seen: Seen }).seen.notifications.map(({ title }) => title),
    );
  await expect.poll(notifications).toEqual(['Invoice File Renamer failed']);
  await app.evaluate(() => {
    (globalThis as unknown as { seen: Seen }).seen.notifications[0]?.emit('click');
  });
  await expect(page.getByLabel('Output')).toContainText('Failed: Input file not found');

  // A run survives closing the window, and can be stopped from a new one.
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Weekly Returns Report' }).click();
  await page.getByRole('button', { name: 'Run in Test' }).click();
  await expect(page.getByLabel('Output')).toContainText('Starting');
  await page.close();
  const reopened = app.waitForEvent('window');
  await app.evaluate(({ app }) => void app.emit('activate'));
  page = await reopened;
  await page.getByRole('button', { name: 'Runs' }).click();
  await expect(page.getByText('In progress')).toBeVisible();
  await page.getByText('In progress').click();

  // Quitting asks first, and Cancel keeps the task running.
  await answer(1);
  await app.evaluate(({ app }) => app.quit());
  await expect.poll(questions).toContain('Stop running tasks and quit?');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByText('You stopped this run before it finished.')).toBeVisible();
  await expect.poll(notifications).toHaveLength(1);
});

test('changes tasks with the framework scripts, only in developer mode', async () => {
  const root = path.join(userData, 'sample');
  const brainPath = path.join(root, 'gaf-core-knowledge');
  const repository = path.resolve(import.meta.dirname, '../../..');
  await cp(path.join(repository, 'sample-workspace'), root, { recursive: true });
  await cp(
    path.join(repository, 'packages/core/node_modules/yaml'),
    path.join(brainPath, 'scripts/node_modules/yaml'),
    { recursive: true, dereference: true },
  );
  const catalog = () => readFile(path.join(brainPath, 'task-registry/task-catalog.yaml'), 'utf8');
  const original = await catalog();

  // Read-only mode refuses every change, even if the page asks for it.
  let page = await app.firstWindow();
  await page.waitForLoadState();
  const refusals = await page.evaluate(
    async (workspace) => {
      const { gaf } = window as unknown as { gaf: GafApi };
      await gaf.addWorkspace(workspace);
      const calls = [
        gaf.listActions(),
        gaf.registerTask({} as Parameters<GafApi['registerTask']>[0]),
        gaf.advanceTask('customer-feedback-digest', 'IN_DEVELOPMENT'),
        gaf.cancelUpdate('daily-sales-summary'),
        gaf.createTask({ id: 'new', name: 'New', request: 'Text' }),
        gaf.getValidation('customer-feedback-digest'),
        gaf.publishLibrary('utils', 'csv-summary', 'patch'),
      ];
      const results = await Promise.allSettled<unknown>(calls);
      return results.map((result) => (result.status === 'rejected' ? String(result.reason) : ''));
    },
    { name: 'Sample', brainPath, libraryPath: path.join(root, 'gaf-automations-library') },
  );
  expect(refusals).toHaveLength(7);
  for (const refusal of refusals) expect(refusal).toContain('only available in developer mode');
  expect(await catalog()).toBe(original);

  await app.close();
  await writeFile(path.join(userData, 'config.json'), JSON.stringify({ mode: 'developer' }));
  await launch();
  await app.evaluate(({ dialog }) => {
    const details: string[] = [];
    Object.assign(globalThis, { details, answer: 1 });
    dialog.showMessageBox = ((options: Electron.MessageBoxOptions) => {
      details.push(options.detail ?? '');
      const response = (globalThis as unknown as { answer: number }).answer;
      return Promise.resolve({ response, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
  });
  const details = () =>
    app.evaluate(() => (globalThis as unknown as { details: string[] }).details);

  page = await app.firstWindow();
  await page.getByRole('button', { name: 'Customer Feedback Digest' }).click();
  const approve = page.getByRole('button', { name: 'Approve and start development' });
  await expect(page.getByText('Still missing: Output format.')).toBeVisible();
  await expect(approve).toBeDisabled();
  const library = path.join(root, 'gaf-automations-library');
  const definition = path.join(library, 'Test/customer-feedback-digest/task-definition.md');
  const text = await readFile(definition, 'utf8');
  await writeFile(definition, text.replace('TODO: agree the digest format', 'One text file'));
  await approve.click();
  await expect.poll(details).toHaveLength(1);
  expect((await details())[0]).toContain('node scripts/register-task.js payload.json');
  expect((await details())[0]).toContain('"status": "APPROVED"');
  expect((await details())[0]).toContain('"status": "IN_DEVELOPMENT"');
  expect(await catalog()).toBe(original);

  await app.evaluate(() => void Object.assign(globalThis, { answer: 0 }));
  await approve.click();
  await expect(
    page.getByText('Done: Approve and start development of Customer Feedback Digest'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Validate with Claude' })).toBeEnabled();
  await expect(page.getByRole('region', { name: 'Problems' })).toBeHidden();

  // A task without a report can't be deployed, even if the page asks for it.
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Weekly Returns Report' }).click();
  await expect(page.getByRole('button', { name: 'Validate with Claude' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Deploy' })).toBeHidden();
  const refusal = await page.evaluate(() =>
    (window as unknown as { gaf: GafApi }).gaf
      .advanceTask('weekly-returns-report', 'ACTIVE')
      .catch(String),
  );
  expect(refusal).toContain('Validate the task with Claude first.');

  // An update goes through the whole process, while production stays as it is.
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Daily Sales Summary' }).click();
  await page.getByRole('button', { name: 'Start an update' }).click();
  await expect(page.getByRole('heading', { name: 'Update: Draft' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'In production: version 1.0.0' })).toBeVisible();
  await expect(approve).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Run now' })).toBeEnabled();

  // The update can be given up.
  await page.getByRole('button', { name: 'Cancel update' }).click();
  await expect(page.getByText('Done: Cancel the update of Daily Sales Summary')).toBeVisible();
  expect((await details()).at(-1)).toContain('node scripts/cancel-update.js daily-sales-summary');
  await expect(page.getByRole('button', { name: 'Start an update' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Cancel update' })).toBeHidden();

  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Low Stock Alert' }).click();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Published: 1.0.0')).toBeVisible();

  await page.getByRole('button', { name: 'Changes' }).click();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(4);
});

// The stand-in is a script, which Windows can't start as a program.
test('asks before Claude changes anything', async () => {
  test.skip(process.platform === 'win32');
  const root = path.join(userData, 'sample');
  await cp(path.resolve(import.meta.dirname, '../../../sample-workspace'), root, {
    recursive: true,
  });
  const claude = path.join(userData, 'claude');
  const standIn = await readFile(path.join(import.meta.dirname, 'fake-claude.mjs'), 'utf8');
  await writeFile(claude, `#!${process.execPath}\n${standIn}`);
  await chmod(claude, 0o755);
  await app.close();
  await writeFile(path.join(userData, 'config.json'), JSON.stringify({ mode: 'developer' }));
  const libraryPath = path.join(root, 'gaf-automations-library');
  const workspace = { id: 'sample', name: 'Sample', libraryPath };
  await writeFile(
    path.join(userData, 'settings.json'),
    JSON.stringify({
      workspaces: [{ ...workspace, brainPath: path.join(root, 'gaf-core-knowledge') }],
      activeWorkspaceId: 'sample',
      claudePath: claude,
    }),
  );
  await launch();
  await app.evaluate(({ dialog, Notification }) => {
    const questions: string[] = [];
    Object.assign(globalThis, { questions });
    Notification.prototype.show = () => undefined;
    dialog.showMessageBox = ((options: Electron.MessageBoxOptions) => {
      questions.push(options.message);
      return Promise.resolve({ response: 1, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
  });

  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Sessions' }).click();
  await expect(page.getByText('signed in with your Pro plan')).toBeVisible();
  const note = path.join(libraryPath, 'note.txt');
  await page.getByLabel('What do you want to do?').fill('Write a note');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('region', { name: 'Claude wants to write a file' })).toContainText(
    note,
  );
  await page.getByRole('button', { name: 'Don’t allow' }).click();
  await expect(page.getByText('I couldn’t write it. Skills: 10')).toBeVisible();
  await expect(access(note)).rejects.toThrow();

  await page.getByLabel('Reply').fill('Try again');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByRole('button', { name: 'Allow once' }).click();
  await expect(page.getByText('I continued and wrote it. Skills: 10')).toBeVisible();
  expect(await readFile(note, 'utf8')).toBe('hello');

  // In a task's session, a changed definition must be approved before anything else changes.
  await rm(note);
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Invoice File Renamer' }).click();
  await page.getByRole('button', { name: 'Work with Claude' }).click();
  await page.getByLabel('What do you want to do?').fill('Change the goal');
  await page.getByRole('button', { name: 'Start session' }).click();
  await page.getByRole('button', { name: 'Allow once' }).click();
  // The Sessions screen stays loaded behind this one, with the first session.
  const panel = page.getByRole('tabpanel', { name: 'Sessions' });
  const approval = panel.getByRole('region', { name: 'New definition' });
  await expect(approval).toContainText('Added:   3. COPY');
  await expect(panel.getByText('I couldn’t write it. Skills: 10')).toBeVisible();
  await expect(access(note)).rejects.toThrow();
  await expect(
    page.evaluate(() =>
      (window as unknown as { gaf: GafApi }).gaf.advanceTask('invoice-file-renamer', 'VALIDATED'),
    ),
  ).rejects.toThrow('The task’s definition changed. Approve it first');
  await approval.getByRole('button', { name: 'Approve and continue' }).click();
  await page.getByRole('button', { name: 'Allow once' }).click();
  await expect(panel.getByText('I continued and wrote it. Skills: 10')).toBeVisible();
  await expect(approval).toBeHidden();
  expect(await readFile(note, 'utf8')).toBe('hello');
  await page.getByRole('button', { name: 'Sessions', exact: true }).click();
  await page.getByRole('button', { name: 'All sessions' }).click();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveText([
    /Change the goalInvoice File Renamer/,
    /Write a noteWhole workspace/,
  ]);
  await page.getByRole('button', { name: /Write a note/ }).click();

  // The system keeps Claude Code out of Production, even if it doesn't ask.
  const code = path.join(libraryPath, 'Production/daily-sales-summary/run.js');
  const original = await readFile(code, 'utf8');
  await page.getByLabel('Reply').fill('Break production');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Production refused: EPERM')).toBeVisible();
  expect(await readFile(code, 'utf8')).toBe(original);

  // Claude's own tools: a report, a status that the user allows, and then the user's deploy.
  await rm(note);
  await cp(
    path.resolve(import.meta.dirname, '../../../packages/core/node_modules/yaml'),
    path.join(root, 'gaf-core-knowledge/scripts/node_modules/yaml'),
    { recursive: true, dereference: true },
  );
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Invoice File Renamer' }).click();
  await page.getByRole('button', { name: 'Validate with Claude' }).click();
  const change = page.getByRole('region', {
    name: 'Claude wants to change the status to “Validated”',
  });
  await expect(change).toContainText('Passed: Secrets');
  await expect(change).toContainText('The code changed after the last run in Test.');
  await change.getByRole('button', { name: 'Allow once' }).click();
  await expect(page.getByRole('button', { name: 'Deploy' })).toBeEnabled();
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = () => Promise.resolve({ response: 0, checkboxChecked: false });
  });
  await page.getByRole('button', { name: 'Deploy' }).click();
  await expect(page.getByRole('heading', { name: 'In production: version 1.0.0' })).toBeVisible();
  await access(path.join(libraryPath, 'Production/invoice-file-renamer/run.js'));

  // A new task starts a session of its own.
  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'New task' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Stock Count');
  await page.getByLabel('What the task owner told you').fill('Create the draft, please.');
  const sales = path.join(userData, 'sales.csv');
  await writeFile(sales, 'product,total\n');
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
  }, sales);
  await page.getByRole('button', { name: 'Add files' }).click();
  await expect(page.getByRole('button', { name: 'Remove sales.csv' })).toBeVisible();
  await page.getByRole('button', { name: 'Create with Claude' }).click();
  await expect(
    page.getByText('Input files, already in work/Test/input/StockCount: sales.csv'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Allow once' }).click();
  await page.getByRole('button', { name: 'Allow once' }).click();
  await page
    .getByRole('region', { name: 'Claude wants to register Stock Count as a draft' })
    .getByRole('button', { name: 'Allow once' })
    .click();
  await page.getByRole('button', { name: 'Task: Stock Count' }).click();
  await expect(page.getByText(/Still missing: Owner/)).toBeVisible();

  // Its files are in the framework's folder. Replacing one needs a yes.
  await page.getByRole('tab', { name: 'Files' }).click();
  const input = page.getByRole('region', { name: 'Input files in Test' });
  await expect(input).toContainText('sales.csv');
  const copy = path.join(libraryPath, 'work/Test/input/StockCount/sales.csv');
  await writeFile(sales, 'changed');
  const answer = (response: number) =>
    app.evaluate(({ dialog }, response) => {
      dialog.showMessageBox = ((options: Electron.MessageBoxOptions) => {
        dialog.showMessageBox = () => Promise.reject(new Error('Asked twice'));
        (globalThis as unknown as { asked: string }).asked = `${options.message} ${response}`;
        return Promise.resolve({ response, checkboxChecked: false });
      }) as typeof dialog.showMessageBox;
    }, response);
  const asked = () => app.evaluate(() => (globalThis as unknown as { asked?: string }).asked);
  const content = (file: string) => readFile(file, 'utf8').catch(() => undefined);
  await answer(1);
  await input.getByRole('button', { name: 'Add files' }).click();
  await expect.poll(asked).toBe('Replace sales.csv in work/Test/input/StockCount? 1');
  await page.waitForTimeout(300);
  expect(await content(copy)).toBe('product,total\n');
  await answer(0);
  await input.getByRole('button', { name: 'Add files' }).click();
  await expect.poll(() => content(copy)).toBe('changed');
  await page
    .getByRole('region', { name: 'Input files in Production' })
    .getByRole('button', { name: 'Add files' })
    .click();
  await expect
    .poll(() => content(path.join(libraryPath, 'work/Production/input/StockCount/sales.csv')))
    .toBe('changed');
  await page.getByRole('button', { name: 'Sessions', exact: true }).click();
  await page.getByRole('button', { name: 'All sessions' }).click();
  await page.getByRole('button', { name: /Write a note/ }).click();

  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = ((options: Electron.MessageBoxOptions) => {
      (globalThis as unknown as { questions: string[] }).questions.push(options.message);
      return Promise.resolve({ response: 1, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
  });

  // Quitting asks first while Claude is waiting. Stopping never allows the request.
  await page.getByLabel('Reply').fill('Once more');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('button', { name: 'Allow once' })).toBeVisible();
  await app.evaluate(({ app }) => app.quit());
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { questions: string[] }).questions))
    .toEqual(['Stop the work in progress and quit?']);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Stopped' })).toBeVisible();
  await expect(access(note)).rejects.toThrow();
});
