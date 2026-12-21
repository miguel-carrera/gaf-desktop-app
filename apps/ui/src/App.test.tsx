import type {
  ChangeKind,
  Registry,
  RunLink,
  RunRecord,
  TaskDetail,
  TaskSummary,
  WorkspaceState,
} from '@gaf/console-core/ipc';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';

const shop = { id: 'shop', name: 'Shop', brainPath: '/shop/brain', libraryPath: '/shop/library' };
const other = { ...shop, id: 'other', name: 'Other' };
const open: WorkspaceState = { workspaces: [shop, other], activeWorkspaceId: 'shop' };

function task(id: string, values: Partial<TaskSummary> = {}): TaskSummary {
  return {
    id,
    name: id,
    version: '1.0.0',
    status: 'ACTIVE',
    environment: 'production',
    complexityTier: 'SIMPLE',
    owner: 'Sales',
    trigger: 'MANUAL',
    businessGoal: '',
    successMetric: '',
    location: `Production/${id}`,
    inCatalog: true,
    runCounts: { success: 0, failed: 0 },
    issues: [],
    ...values,
  };
}

const tasks = [
  task('Stock Alert', {
    owner: 'Warehouse',
    issues: [{ code: 'unpublished-library', message: 'Uses utils/csv.' }],
  }),
  task('Sales Summary', {
    runCounts: { success: 11, failed: 2 },
    lastRun: {
      id: 'run',
      taskId: 'Sales Summary',
      taskName: 'Sales Summary',
      agentId: 'agent',
      environment: 'production',
      status: 'unconfirmed',
      startedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      file: '/run.json',
    },
  }),
  task('New Report', { status: 'DRAFT', environment: 'test' }),
];

function run(id: string, values: Partial<RunRecord> = {}): RunRecord {
  return {
    id,
    taskId: 'Sales Summary',
    taskName: 'Sales Summary',
    agentId: 'agent',
    environment: 'production',
    status: 'success',
    startedAt: new Date().toISOString(),
    durationMs: 14_000,
    file: `/logs/${id}.json`,
    ...values,
  };
}

const runs = [
  run('a'),
  run('b', { taskId: 'New Report', taskName: 'New Report', environment: 'test' }),
  run('c', { startedAt: '2020-03-04T12:00:00Z', status: 'failed', errorMessage: 'Bad price' }),
];

const detail = (id: string): TaskDetail => ({
  ...(tasks.find((candidate) => candidate.id === id) ?? task(id)),
  businessGoal: 'Save time.',
  registeredAt: '2026-10-20',
  folder: `/shop/library/${id}`,
  files: ['run.js'],
  runnableIn: ['test', 'production'],
  automationDoc:
    '---\nSTATUS: Active\n---\n# Guide title\n[Site](https://example.com)\n\n<script>x</script>',
  manifestText: 'task_id: x',
});

const registry: Registry = {
  storageNodes: [{ id: 'files', properties: { alias: 'Work folder', purpose: 'Keeps files.' } }],
  entities: [
    {
      id: 'sales',
      kind: 'object_prefix',
      properties: { title: 'Sales files', storage_id: 'files', fields: [{ name: 'price' }] },
    },
    { id: 'orders', kind: 'table', properties: {} },
  ],
  allowedValues: [{ title: 'Status', values: [{ value: 'LOW', meaning: 'Minor.' }] }],
  issues: [],
};

let openRun: (link: RunLink) => void;
let notify: (kinds: ChangeKind[]) => void;

function renderApp(api: Partial<Window['gaf']> = {}) {
  window.gaf = {
    getAppInfo: () =>
      Promise.resolve({
        appVersion: '1.2.3',
        electronVersion: '45.0.0',
        nodeVersion: '24.0.0',
        platform: 'darwin',
      }),
    getConfig: () => Promise.resolve({ mode: 'readonly', file: '/config.json' }),
    getWorkspaces: () => Promise.resolve(open),
    listTasks: () => Promise.resolve({ tasks, issues: [] }),
    getTask: (id) => Promise.resolve(detail(id)),
    listRuns: ({ taskId, environment } = {}) =>
      Promise.resolve(
        runs.filter(
          (run) =>
            (!taskId || run.taskId === taskId) && (!environment || run.environment === environment),
        ),
      ),
    getRegistry: () => Promise.resolve(registry),
    getNode: () => Promise.resolve({ path: '/bin/node', version: '24.0.0', supported: true }),
    getRunOutput: () => Promise.resolve({ text: 'Read 3 sales', truncated: false }),
    onRunOutput: () => () => undefined,
    onOpenRun: (callback) => {
      openRun = callback;
      return () => undefined;
    },
    onWorkspaceChanged: (callback) => {
      notify = callback;
      return () => undefined;
    },
    ...api,
  } as Window['gaf'];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

const developer: Partial<Window['gaf']> = {
  getConfig: () => Promise.resolve({ mode: 'developer', file: '/config.json' }),
};

/** Names in the first column, in order. */
const shownTasks = async () => {
  const [, ...rows] = within(await screen.findByRole('table')).getAllByRole('row');
  return rows.map((row) => row.querySelector('button')?.textContent);
};

// jsdom has no layout, so it doesn't implement scrolling.
Element.prototype.scrollIntoView = vi.fn();

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

it('shows read-only users only production tasks', async () => {
  renderApp();
  expect(await shownTasks()).toEqual(['Sales Summary', 'Stock Alert']);
  expect(screen.getByText('Read-only mode')).toBeDefined();
  const row = screen.getByRole('row', { name: /Sales Summary/ });
  expect(row.textContent).toContain('Unconfirmed5 minutes ago85%');
  expect(screen.getByRole('row', { name: /Stock Alert/ }).textContent).toContain('No runs yet–');
});

it('shows developers every task and its environment', async () => {
  renderApp(developer);
  expect(await shownTasks()).toEqual(['New Report', 'Sales Summary', 'Stock Alert']);
  expect(screen.getByText('Sales · Manual · Test')).toBeDefined();
  expect(screen.getByText('Developer mode')).toBeDefined();
});

it('filters tasks by text, status, and problems', async () => {
  renderApp(developer);
  const search = await screen.findByRole('searchbox');
  fireEvent.change(search, { target: { value: ' warehouse ' } });
  expect(await shownTasks()).toEqual(['Stock Alert']);
  fireEvent.change(search, { target: { value: 'nothing' } });
  expect(screen.getByText('No tasks match your filters.')).toBeDefined();
  fireEvent.change(search, { target: { value: '' } });

  const status = screen.getByRole('combobox', { name: 'Status' });
  expect([...status.children].map((option) => option.textContent)).toEqual([
    'All statuses',
    'Draft',
    'Active',
  ]);
  fireEvent.change(status, { target: { value: 'DRAFT' } });
  expect(await shownTasks()).toEqual(['New Report']);
  fireEvent.change(status, { target: { value: '' } });

  expect(screen.queryByText('Uses utils/csv.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
  expect(await shownTasks()).toEqual(['Stock Alert']);
  expect(screen.getByText('Uses utils/csv.')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Show all tasks' }));
  expect(await shownTasks()).toHaveLength(3);
});

it('reloads tasks when files change', async () => {
  const listTasks = vi
    .fn<Window['gaf']['listTasks']>()
    .mockResolvedValueOnce({ tasks: [], issues: [] })
    .mockResolvedValue({ tasks, issues: [{ code: 'invalid-log', message: 'Broken log.' }] });
  renderApp({ listTasks });
  expect(await screen.findByText('This workspace has no tasks in production.')).toBeDefined();
  act(() => notify(['tasks']));
  expect(await shownTasks()).toHaveLength(2);
  expect(screen.getByText('Broken log.')).toBeDefined();
});

it('explains why tasks can’t be read, and tries again', async () => {
  const listTasks = vi
    .fn<Window['gaf']['listTasks']>()
    .mockRejectedValueOnce(
      new Error("Error invoking remote method 'tasks:list': Error: The catalog is missing."),
    )
    .mockResolvedValue({ tasks, issues: [] });
  renderApp({ listTasks });
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('shownThe catalog is missing.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await shownTasks()).toHaveLength(2);
});

it('adds the first workspace', async () => {
  const addWorkspace = vi
    .fn<Window['gaf']['addWorkspace']>()
    .mockRejectedValueOnce(new Error('The core-knowledge folder has no scripts folder.'))
    .mockResolvedValue({ workspaces: [shop], activeWorkspaceId: 'shop' });
  renderApp({
    getWorkspaces: () => Promise.resolve({ workspaces: [] }),
    chooseFolder: vi
      .fn<Window['gaf']['chooseFolder']>()
      .mockResolvedValueOnce('/shop/brain')
      .mockResolvedValueOnce(null)
      .mockResolvedValue('/shop/library'),
    addWorkspace,
  });
  expect(await screen.findByText('Welcome to GAF Console')).toBeDefined();
  expect(await screen.findByText('Version 1.2.3')).toBeDefined();
  const add = screen.getByRole('button', { name: 'Add workspace' });
  fireEvent.click(add);
  expect(screen.getByRole('alert').textContent).toContain('choose both folders');
  expect(addWorkspace).not.toHaveBeenCalled();

  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Shop ' } });
  const choose = (name: string) =>
    fireEvent.click(within(screen.getByRole('group', { name })).getByRole('button'));
  choose('Core knowledge folder');
  expect(await screen.findByText('/shop/brain')).toBeDefined();
  // Cancelling the folder picker keeps the earlier choice.
  choose('Core knowledge folder');
  await act(() => Promise.resolve());
  expect(screen.getByText('/shop/brain')).toBeDefined();
  choose('Automations library folder');
  expect(await screen.findByText('/shop/library')).toBeDefined();

  fireEvent.click(add);
  expect(await screen.findByText(/no scripts folder/)).toBeDefined();
  fireEvent.click(add);
  expect(await shownTasks()).toHaveLength(2);
  expect(addWorkspace).toHaveBeenLastCalledWith({
    name: 'Shop',
    brainPath: '/shop/brain',
    libraryPath: '/shop/library',
  });
});

it('switches between workspaces and removes them', async () => {
  const listTasks = vi
    .fn<Window['gaf']['listTasks']>()
    .mockResolvedValueOnce({ tasks, issues: [] })
    .mockResolvedValue({ tasks: [task('Other Task')], issues: [] });
  renderApp({
    listTasks,
    removeWorkspace: () => Promise.resolve({ workspaces: [shop], activeWorkspaceId: 'shop' }),
    activateWorkspace: (id) => Promise.resolve({ ...open, activeWorkspaceId: id }),
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Workspace: Shop' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open Other' }));
  expect(await shownTasks()).toEqual(['Other Task']);

  fireEvent.click(screen.getByRole('button', { name: 'Workspace: Other' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove Other from the list' }));
  expect(await screen.findByRole('button', { name: 'Workspace: Shop' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Open Other' })).toBeNull();
});

it('explains why a broken config file was not used', async () => {
  renderApp({
    getConfig: () =>
      Promise.resolve({ mode: 'readonly', file: '/config.json', problem: 'Not valid JSON.' }),
  });
  expect((await screen.findByRole('alert')).textContent).toContain('Not valid JSON.');
  expect(await shownTasks()).toHaveLength(2);
});

it('recovers when the app doesn’t respond', async () => {
  const getWorkspaces = vi
    .fn<Window['gaf']['getWorkspaces']>()
    .mockRejectedValueOnce(new Error('no reply'))
    .mockResolvedValue(open);
  renderApp({ getWorkspaces });
  expect((await screen.findByRole('alert')).textContent).toContain('no reply');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await shownTasks()).toHaveLength(2);
});

const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
// Radix tabs react to the mouse button going down.
const openTab = async (name: string | RegExp) =>
  fireEvent.mouseDown(await screen.findByRole('tab', { name }));

it('opens a task and returns to the same filtered list', async () => {
  renderApp();
  fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'stock' } });
  await press('Stock Alert');
  expect(await screen.findByText('Save time.')).toBeDefined();
  expect(screen.getByText('2026-10-20')).toBeDefined();
  expect(screen.getByRole('region', { name: 'Problems' }).textContent).toContain('Uses utils/csv.');
  expect(screen.queryByRole('heading', { name: 'Tasks' })).toBeNull();

  await openTab('Run history');
  expect(await screen.findByText('This task hasn’t run yet.')).toBeDefined();

  await press('Back');
  expect(await shownTasks()).toEqual(['Stock Alert']);
});

it('shows task documents without running or opening their content', async () => {
  renderApp();
  await press('Sales Summary');
  await openTab('Documentation');
  expect(await screen.findByRole('heading', { name: 'Guide title' })).toBeDefined();
  expect(screen.queryByText(/STATUS: Active/)).toBeNull();
  expect(screen.getByTitle('https://example.com').textContent).toBe('Site');
  expect(screen.queryByRole('link')).toBeNull();
  expect(document.querySelector('.markdown script')).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Definition' })).toBeNull();
  await openTab('Manifest');
  expect(await screen.findByText('task_id: x')).toBeDefined();
});

it('lists runs by day, and opens a task from a run', async () => {
  renderApp();
  await press('Runs');
  const old = await screen.findByRole('region', { name: 'March 4, 2020' });
  expect(old.textContent).toContain('Bad price');
  expect(screen.getByRole('region', { name: 'Today' }).textContent).toContain('14 seconds');
  // Read-only users see only production runs.
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.queryByRole('combobox', { name: 'Environment' })).toBeNull();

  fireEvent.change(screen.getByRole('combobox', { name: 'Result' }), {
    target: { value: 'failed' },
  });
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  fireEvent.click(screen.getByText('Bad price', { selector: 'summary *' }));
  await press('Open task');
  expect(await screen.findByRole('heading', { name: /Sales Summary/ })).toBeDefined();
  await press('Back');
  expect(await screen.findByRole('heading', { name: 'Runs' })).toBeDefined();
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
});

it('lets developers filter runs by task and environment', async () => {
  renderApp(developer);
  await press('Runs');
  await screen.findByRole('region', { name: 'Today' });
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  const filter = (name: string, value: string) =>
    fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
  filter('Environment', 'test');
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  filter('Task', 'Sales Summary');
  expect(screen.getByText('No runs match your filters.')).toBeDefined();
});

it('shows a long history in parts', async () => {
  renderApp({
    listRuns: () => Promise.resolve(Array.from({ length: 150 }, (_, index) => run(`${index}`))),
  });
  await press('Runs');
  await screen.findByRole('region', { name: 'Today' });
  expect(screen.getAllByRole('listitem')).toHaveLength(100);
  await press('Show older runs');
  expect(screen.getAllByRole('listitem')).toHaveLength(150);
  expect(screen.queryByRole('button', { name: 'Show older runs' })).toBeNull();
});

it('hides Lifecycle and Registry in read-only mode', async () => {
  renderApp();
  const menu = await screen.findByRole('navigation');
  expect(
    within(menu)
      .getAllByRole('button')
      .map((item) => item.textContent),
  ).toEqual(['Tasks', 'Runs']);
});

it('groups tasks by status, including an unknown one', async () => {
  renderApp({
    ...developer,
    listTasks: () =>
      Promise.resolve({ tasks: [...tasks, task('Odd', { status: 'PAUSED' })], issues: [] }),
  });
  await press('Lifecycle');
  const active = await screen.findByRole('region', { name: 'Active' });
  expect(within(active).getAllByRole('button')).toHaveLength(2);
  expect(active.textContent).toContain('Uses an unpublished library');
  expect(screen.getByRole('region', { name: 'Paused' }).textContent).toContain('Odd');
  const draft = screen.getByRole('region', { name: 'Draft' });
  fireEvent.click(within(draft).getByRole('button'));
  expect(await screen.findByText('/shop/library/New Report')).toBeDefined();
});

it('shows and searches the registry', async () => {
  renderApp(developer);
  await press('Registry');
  const sales = (await screen.findByText('Sales files', { selector: 'summary *' })).closest('li');
  expect(sales?.textContent).toContain('Work folder');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'PRICE' } });
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  await openTab(/Allowed values/);
  expect(await screen.findByText('Nothing matches your search.')).toBeDefined();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
  expect(screen.getByText('Minor.')).toBeDefined();
});

it('runs a task, shows its output, and stops it', async () => {
  let status: RunRecord['status'] = 'running';
  let started = false;
  const startRun = vi.fn(() => {
    started = true;
    return Promise.resolve('new');
  });
  const stopRun = vi.fn(() => {
    status = 'interrupted';
    return Promise.resolve(true);
  });
  const active = run('new', { consoleRunId: 'new', stoppedByUser: true });
  delete active.durationMs;
  renderApp({
    ...developer,
    startRun,
    stopRun,
    listRuns: () => Promise.resolve(started ? [{ ...active, status }] : []),
  });
  await press('Sales Summary');
  // Starts in the task's own environment unless the user picks another one.
  const environment = await screen.findByRole('combobox', { name: 'Run in' });
  expect((environment as HTMLSelectElement).value).toBe('production');
  fireEvent.change(environment, { target: { value: 'test' } });
  await press('Run now');
  expect((await screen.findByLabelText('Output')).textContent).toBe('Read 3 sales');
  expect(startRun).toHaveBeenCalledWith('Sales Summary', 'test');

  await press('Stop');
  act(() => notify(['runs', 'tasks']));
  expect(await screen.findByText('You stopped this run before it finished.')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
});

it('explains why a task can’t start, and offers read-only users only production', async () => {
  renderApp({ startRun: () => Promise.reject(new Error('Node is not installed.')) });
  await press('Sales Summary');
  await press('Run now');
  expect((await screen.findByRole('alert')).textContent).toBe('Node is not installed.');
  expect(screen.queryByRole('combobox', { name: 'Run in' })).toBeNull();
});

it('stays on the overview when the user cancels the start', async () => {
  const startRun = vi.fn(() => Promise.resolve(null));
  renderApp({ startRun });
  await press('Sales Summary');
  await press('Run now');
  expect(await screen.findByRole('button', { name: 'Run now' })).toBeDefined();
  expect(startRun).toHaveBeenCalledOnce();
  expect(screen.getByText('Save time.')).toBeDefined();
});

it('opens the run of a notification', async () => {
  window.location.hash = '#taskId=Sales+Summary&runId=c';
  renderApp();
  const day = await screen.findByRole('region', { name: 'March 4, 2020' });
  expect(day.querySelector('details')?.open).toBe(true);

  act(() => openRun({ taskId: 'Sales Summary', runId: 'a' }));
  const today = await screen.findByRole('region', { name: 'Today' });
  expect(today.querySelector('details')?.open).toBe(true);
});

it('helps when Node is missing', async () => {
  renderApp({
    getNode: () => Promise.resolve({ supported: false, problem: 'Node is not installed.' }),
    chooseNode: () => Promise.resolve({ path: '/my/node', version: '22.0.0', supported: true }),
  });
  await press('Workspace: Shop');
  expect((await screen.findByRole('alert')).textContent).toBe('Node is not installed.');
  await press('Choose another Node');
  expect(await screen.findByText('/my/node')).toBeDefined();
  expect(screen.queryByRole('alert')).toBeNull();
});
