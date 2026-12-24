import type {
  ActionRecord,
  ChangeKind,
  Environment,
  GafApi,
  Registry,
  RunLink,
  RunRecord,
  SessionDetail,
  TaskDetail,
  TaskSummary,
  ValidationState,
  WorkspaceState,
} from '@gaf/console-core/ipc';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, afterEach, expect, it, vi } from 'vitest';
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
  runnableIn: ['test', 'production'],
  parameters: {},
  unpublishedLibraries: [],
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
let openSession: (id: string) => void;
let sessionChanged: (id: string) => void;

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
    listLibraries: () => Promise.resolve([]),
    listActions: () => Promise.resolve([]),
    getNode: () => Promise.resolve({ path: '/bin/node', version: '24.0.0', supported: true }),
    getTools: () =>
      Promise.resolve({
        git: { path: '/bin/git', version: '2.50.1' },
        python: {},
        runtime: 'nodejs',
      }),
    getRunOutput: () => Promise.resolve({ text: 'Read 3 sales', truncated: false }),
    onRunOutput: () => () => undefined,
    onOpenRun: (callback) => {
      openRun = callback;
      return () => undefined;
    },
    getClaude: () =>
      Promise.resolve({
        path: '/bin/claude',
        version: '2.1.354',
        supported: true,
        payment: { kind: 'plan', plan: 'pro' },
      }),
    listSessions: () => Promise.resolve({ sessions: [], limits: [] }),
    getDefinitionChange: () => Promise.resolve(null),
    onSessionChanged: (callback) => {
      sessionChanged = callback;
      return () => undefined;
    },
    onOpenSession: (callback) => {
      openSession = callback;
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
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    disconnect() {}
  },
);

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
    'In production',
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

it('creates a workspace', async () => {
  const createWorkspace = vi
    .fn<Window['gaf']['createWorkspace']>()
    .mockRejectedValueOnce(new Error('This folder already exists: /docs/shop'))
    .mockResolvedValue({ workspaces: [shop], activeWorkspaceId: 'shop' });
  renderApp({
    ...developer,
    getWorkspaces: () => Promise.resolve({ workspaces: [] }),
    chooseFolder: () => Promise.resolve('/docs'),
    createWorkspace,
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Create a new one' }));
  const create = screen.getByRole('button', { name: 'Create workspace' });
  fireEvent.click(create);
  expect(screen.getByRole('alert').textContent).toContain('choose where');
  expect(createWorkspace).not.toHaveBeenCalled();

  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: ' Shop ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }));
  expect(await screen.findByText('/docs')).toBeDefined();
  fireEvent.click(create);
  expect(await screen.findByText(/already exists/)).toBeDefined();
  fireEvent.click(create);
  expect(await shownTasks()).toHaveLength(3);
  expect(createWorkspace).toHaveBeenLastCalledWith({ name: 'Shop', parentPath: '/docs' });
});

it('offers to create a workspace only in developer mode', async () => {
  renderApp({ getWorkspaces: () => Promise.resolve({ workspaces: [] }) });
  await screen.findByText('Add a workspace');
  expect(screen.queryByRole('button', { name: 'Create a new one' })).toBeNull();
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
  const active = await screen.findByRole('region', { name: 'In production' });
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
  await press('Run in Test');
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
  expect(screen.queryByRole('button', { name: 'Run in Test' })).toBeNull();
});

it('offers Run now only for a deployed task', async () => {
  const startRun = vi.fn(() => Promise.resolve(null));
  let runnableIn: Environment[] = ['test'];
  const getTask: GafApi['getTask'] = (id) => Promise.resolve({ ...detail(id), runnableIn });
  renderApp({ ...developer, startRun, getTask });
  await press('New Report');
  expect(await screen.findByRole('button', { name: 'Run in Test' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull();

  runnableIn = ['test', 'production'];
  act(() => notify(['tasks']));
  await press('Run now');
  expect(startRun).toHaveBeenCalledWith('New Report', 'production');
});

describe('a task with parameters', () => {
  const period = { name: 'period', label: 'Month', type: 'month', required: true } as const;
  const options = ['UPS', 'DHL'].map((value) => ({ value, label: value }));
  const carrier = { name: 'carrier', label: 'Carrier', type: 'list', required: false } as const;
  const getTask: GafApi['getTask'] = (id) =>
    Promise.resolve({
      ...detail(id),
      parameters: {
        test: [
          { ...period, default: '2026-08' },
          { ...carrier, options, help: 'Empty: all' },
        ],
        production: [period],
      },
    });

  it('asks for them first, and passes them on', async () => {
    const startRun = vi.fn(() => Promise.resolve('new'));
    const parameters = [{ name: 'period', label: 'Month', value: '08-2026' }];
    const listRuns = () => Promise.resolve([run('new', { parameters })]);
    renderApp({ ...developer, startRun, getTask, listRuns });
    await press('Sales Summary');
    await press('Run in Test');
    const form = await screen.findByRole('form', { name: 'Run Sales Summary in Test' });
    expect(startRun).not.toHaveBeenCalled();
    expect(within(form).getByLabelText<HTMLInputElement>('Month').value).toBe('2026-08');
    expect(form.textContent).toContain('Empty: all');
    fireEvent.change(within(form).getByLabelText(/Carrier/), { target: { value: 'DHL' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Start' }));
    await vi.waitFor(() =>
      expect(startRun).toHaveBeenCalledWith('Sales Summary', 'test', {
        period: '2026-08',
        carrier: 'DHL',
      }),
    );
    expect((await screen.findAllByText('Month: 08-2026')).length).toBeGreaterThan(0);
  });

  it('shows the form of the production version, and doesn’t start without a value', async () => {
    const startRun = vi.fn(() => Promise.reject(new Error('Month is missing.')));
    renderApp({ startRun, getTask });
    await press('Sales Summary');
    await press('Run now');
    const form = await screen.findByRole('form', { name: 'Run Sales Summary in production' });
    expect(within(form).queryByLabelText(/Carrier/)).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Start' }));
    expect(startRun).not.toHaveBeenCalled();

    // The main process checks again, and what was entered stays.
    const month = within(form).getByLabelText<HTMLInputElement>('Month');
    fireEvent.change(month, { target: { value: '2026-07' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Start' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Month is missing.');
    expect(month.value).toBe('2026-07');
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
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

const record = (values: Partial<ActionRecord> = {}): ActionRecord => ({
  id: 'action',
  title: 'Approve New Report',
  startedAt: new Date().toISOString(),
  command: 'node scripts/register-task.js payload.json',
  exitCode: 0,
  output: 'Updated task',
  succeeded: true,
  ...values,
});

it('moves a task to its next step and shows the result', async () => {
  let status = 'DRAFT';
  const advanceTask = vi
    .fn<Window['gaf']['advanceTask']>()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(record({ succeeded: false, exitCode: 1, output: 'Disk is full' }))
    .mockImplementationOnce(() => {
      status = 'ACTIVE';
      return Promise.resolve(record());
    });
  renderApp({
    ...developer,
    advanceTask,
    getTask: (id) =>
      Promise.resolve({
        ...detail(id),
        definition: '# The definition',
        status,
        nextStep:
          status === 'DRAFT'
            ? { status: 'IN_DEVELOPMENT' }
            : { status: 'DRAFT', blockedBy: 'There is no copy.' },
        ...(status === 'ACTIVE' && { otherStep: { status: 'DEPRECATED' } }),
      }),
  });
  const approve = 'Approve and start development';
  await press('New Report');
  await press('Read the definition');
  expect(await screen.findByRole('heading', { name: 'The definition' })).toBeDefined();
  await press(approve);
  // Canceled, so nothing is shown.
  expect(advanceTask).toHaveBeenCalledWith('New Report', 'IN_DEVELOPMENT');
  await press(approve);
  expect((await screen.findByRole('alert')).textContent).toContain('Disk is full');
  await press(approve);
  expect((await screen.findByRole('status')).textContent).toBe('Done: Approve New Report');
  const next = await screen.findByRole<HTMLButtonElement>('button', { name: 'Start an update' });
  expect(next.disabled).toBe(true);
  expect(screen.getByText('There is no copy.')).toBeDefined();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Deprecate' }).disabled).toBe(false);
});

it('shows the version in production next to the status of an update', async () => {
  const update = task('New Report', {
    status: 'IN_DEVELOPMENT',
    environment: 'test',
    version: '1.1.0',
    production: { version: '1.0.0' },
  });
  renderApp({ ...developer, listTasks: () => Promise.resolve({ tasks: [update], issues: [] }) });
  expect(await screen.findByText('In production: version 1.0.0')).toBeDefined();
  expect(screen.getByText('Update: In development')).toBeDefined();
});

it('cancels an update of a deployed task', async () => {
  let isUpdate = true;
  const cancelUpdate = vi.fn(() => {
    isUpdate = false;
    return Promise.resolve(record({ title: 'Cancel the update of New Report' }));
  });
  renderApp({
    ...developer,
    cancelUpdate,
    getTask: (id) =>
      Promise.resolve({
        ...detail(id),
        production: { version: '1.0.0' },
        ...(isUpdate
          ? { status: 'DRAFT', nextStep: { status: 'IN_DEVELOPMENT' }, cancelUpdate: {} }
          : { status: 'ACTIVE', nextStep: { status: 'DRAFT' } }),
      }),
  });
  await press('New Report');
  expect(await screen.findByText(/Version 1.0.0 stays in production/)).toBeDefined();
  await press('Cancel update');
  expect(cancelUpdate).toHaveBeenCalledWith('New Report');
  expect((await screen.findByRole('status')).textContent).toBe(
    'Done: Cancel the update of New Report',
  );
  expect(await screen.findByRole('button', { name: 'Start an update' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Cancel update' })).toBeNull();
});

const report: ValidationState = {
  stage: 'passed',
  checks: [{ name: 'Secrets', result: 'pass', evidence: 'Searched every file.' }],
  checkedAt: '2026-12-22T12:00:00Z',
  testRun: 'outdated',
};

it.each([
  ['IN_DEVELOPMENT', 'none', 'Validate with Claude'],
  ['IN_DEVELOPMENT', 'failed', 'Validate again'],
  ['IN_DEVELOPMENT', 'passed', 'Mark as validated'],
  ['VALIDATED', 'outdated', 'Validate again'],
  ['VALIDATED', 'passed', 'Mark as validated'],
  ['VALIDATED', 'confirmed', 'Deploy'],
] as const)('needs a current report before a deploy: %s, %s', async (status, stage, button) => {
  const startSession = vi.fn(() => Promise.resolve('s1'));
  renderApp({
    ...developer,
    startSession,
    getSession: () => Promise.resolve(session),
    getValidation: () => Promise.resolve({ ...report, stage }),
    getTask: (id) =>
      Promise.resolve({
        ...detail(id),
        status,
        nextStep: { status: status === 'VALIDATED' ? 'ACTIVE' : 'VALIDATED' },
        ...(status === 'VALIDATED' && { otherStep: { status: 'VALIDATED' } }),
      }),
  });
  await press('New Report');
  expect(await screen.findByRole('button', { name: button })).toBeDefined();
  const region = screen.getByRole('region', { name: 'Next step' });
  const others = ['Validate with Claude', 'Validate again', 'Mark as validated', 'Deploy'];
  for (const name of others.filter((other) => other !== button)) {
    expect(within(region).queryByRole('button', { name })).toBeNull();
  }
  if (stage !== 'none') {
    expect(region.textContent).toContain('Searched every file.');
    expect(region.textContent).toContain('The code changed after the last run in Test.');
  }
  if (button.startsWith('Validate')) {
    await press(button);
    expect(await screen.findByRole('heading', { name: 'Fix the report' })).toBeDefined();
    expect(startSession).toHaveBeenCalledWith(expect.stringContaining('proof'), 'New Report');
  }
});

it('creates a task with Claude from pasted text', async () => {
  const chooseFiles = vi
    .fn<Window['gaf']['chooseFiles']>()
    .mockResolvedValueOnce(['/home/a/sales.csv', '/home/a/old.csv'])
    .mockResolvedValueOnce(['/home/a/sales.csv']);
  const createTask = vi
    .fn<Window['gaf']['createTask']>()
    .mockRejectedValueOnce(new Error('There is already a task.'))
    .mockResolvedValueOnce('s1');
  renderApp({
    ...developer,
    createTask,
    chooseFiles,
    listNewTaskFiles: (id) =>
      Promise.resolve({ patterns: [`work/{client_id}/${id}`], folders: [] }),
    getSession: () => Promise.resolve(session),
  });
  await press('New task');
  const type = async (label: string, value: string) =>
    fireEvent.change(await screen.findByLabelText(label), { target: { value } });
  await type('Name', 'Relatório de Vendas!');
  expect(screen.getByLabelText<HTMLInputElement>('Task ID').value).toBe('relatorio-de-vendas');
  await type('What the task owner told you', 'Every Monday…');
  await press('Add files');
  await press('Remove old.csv');
  await press('Add files');
  await type('Client id', 'MB');
  await press('Create with Claude');
  expect((await screen.findByRole('alert')).textContent).toBe('There is already a task.');
  await type('Task ID', 'vendas');
  // The folder has the ID, so it's asked again.
  await type('Client id', 'MD');
  await press('Create with Claude');
  expect(await screen.findByRole('heading', { name: 'Fix the report' })).toBeDefined();
  expect(createTask).toHaveBeenLastCalledWith({
    id: 'vendas',
    name: 'Relatório de Vendas!',
    request: 'Every Monday…',
    files: ['/home/a/sales.csv'],
    filesFolder: 'work/MD/vendas',
  });
});

it.each([
  ['developer', ['Test', 'Production']],
  ['readonly', ['Production']],
])('shows the files of a task in %s mode', async (mode, places) => {
  const empty = (path: string) => ({
    patterns: [path],
    folders: [{ path, files: [], hiddenFiles: 0 }],
  });
  const sales = { name: 'sales.csv', size: 1200, changedAt: '2026-01-02T10:00:00Z' };
  const addFiles = vi
    .fn<Window['gaf']['addFiles']>()
    .mockRejectedValueOnce(new Error('The disk is full.'))
    .mockResolvedValue(true);
  const openFilesFolder = vi.fn<Window['gaf']['openFilesFolder']>().mockResolvedValue();
  const listFiles = vi.fn(() =>
    Promise.resolve({
      test: { input: empty('work/Test/input/A'), output: empty('work/Test/output/A') },
      production: {
        input: {
          patterns: ['work/Production/input/A'],
          folders: [{ path: 'work/Production/input/A', files: [sales], hiddenFiles: 7 }],
        },
        output: empty('work/Production/output/A'),
      },
    }),
  );
  renderApp({
    ...(mode === 'developer' && developer),
    listFiles,
    addFiles,
    openFilesFolder,
  });
  await press('Sales Summary');
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Files' }));
  const input = await screen.findByRole('region', { name: 'Input files in Production' });
  expect(input.textContent).toContain('work/Production/input/A');
  expect(input.textContent).toContain('sales.csv2 KB');
  expect(input.textContent).toContain('7 more');
  expect(screen.getAllByRole('region', { name: /^Input files/ })).toHaveLength(places.length);
  fireEvent.click(within(input).getByRole('button', { name: 'Add files' }));
  expect((await screen.findByRole('alert')).textContent).toBe('The disk is full.');
  fireEvent.click(within(input).getByRole('button', { name: 'Add files' }));
  await vi.waitFor(() => expect(listFiles).toHaveBeenCalledTimes(3));
  expect(addFiles).toHaveBeenLastCalledWith(
    'Sales Summary',
    'production',
    'work/Production/input/A',
  );
  const output = screen.getByRole('region', { name: 'Output files in Production' });
  expect(within(output).queryByRole('button', { name: 'Add files' })).toBeNull();
  fireEvent.click(within(output).getByRole('button', { name: 'Open folder' }));
  await vi.waitFor(() =>
    expect(openFilesFolder).toHaveBeenCalledWith(
      'Sales Summary',
      'production',
      'output',
      'work/Production/output/A',
    ),
  );
});

it('asks for the client, and offers nothing where no folder is defined', async () => {
  const addFiles = vi.fn<Window['gaf']['addFiles']>().mockResolvedValue(true);
  const folder = (path: string, name: string) => ({
    path,
    files: [{ name, size: 1, changedAt: '2026-01-02T10:00:00Z' }],
    hiddenFiles: 0,
  });
  renderApp({
    ...developer,
    addFiles,
    listFiles: () =>
      Promise.resolve({
        test: {
          input: {
            patterns: ['work/{client_id}/in'],
            folders: [folder('work/MB/in', 'mb.csv'), folder('work/MD/in', 'md.csv')],
          },
          output: { patterns: 'none', folders: [] },
        },
        production: {
          input: { folders: [] },
          output: { patterns: ['out/{client_id}'], folders: [] },
        },
      }),
  });
  await press('Sales Summary');
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Files' }));
  const region = (name: string) => screen.findByRole('region', { name });
  const input = await region('Input files in Test');
  const add = within(input).getByRole<HTMLButtonElement>('button', { name: 'Add files' });
  const select = within(input).getByLabelText('Folder');
  expect(add.disabled).toBe(true);
  fireEvent.change(select, { target: { value: 'work/MD/in' } });
  expect(input.textContent).toContain('md.csv');
  expect(input.textContent).not.toContain('mb.csv');
  expect(add.disabled).toBe(false);
  fireEvent.change(select, { target: { value: 'work/{client_id}/in' } });
  expect(add.disabled).toBe(true);
  fireEvent.change(within(input).getByLabelText('Client id'), { target: { value: ' DU ' } });
  fireEvent.click(add);
  await vi.waitFor(() =>
    expect(addFiles).toHaveBeenCalledWith('Sales Summary', 'test', 'work/DU/in'),
  );
  expect((await region('Output files in Test')).textContent).toContain('no output files');
  const undefinedInput = await region('Input files in Production');
  expect(undefinedInput.textContent).toContain('isn’t defined');
  expect(within(undefinedInput).queryByRole('button')).toBeNull();
  expect((await region('Output files in Production')).textContent).toContain('No folders yet');
});

it('offers no changes in read-only mode', async () => {
  renderApp({
    getTask: (id) =>
      Promise.resolve({ ...detail(id), inCatalog: false, nextStep: { status: 'DEPRECATED' } }),
  });
  await shownTasks();
  expect(screen.queryByRole('button', { name: 'New task' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Changes' })).toBeNull();
  await press('Sales Summary');
  await screen.findByText('Save time.');
  expect(screen.queryByRole('region', { name: 'Next step' })).toBeNull();
});

it('registers a task from its folder, and keeps the form after a problem', async () => {
  const registerTask = vi
    .fn<Window['gaf']['registerTask']>()
    .mockRejectedValueOnce(new Error('The owner is missing.'))
    .mockResolvedValueOnce(record());
  renderApp({
    ...developer,
    registerTask,
    getTask: (id) => Promise.resolve({ ...detail(id), inCatalog: false, trigger: 'SOMETIMES' }),
  });
  await press('New Report');
  await press('Register');
  expect(screen.getByLabelText<HTMLInputElement>('Task ID').readOnly).toBe(true);
  fireEvent.change(screen.getByLabelText('Success measure'), { target: { value: 'Faster' } });
  await press('Register');
  expect((await screen.findByRole('alert')).textContent).toBe('The owner is missing.');
  await press('Register');
  expect(await screen.findByRole('heading', { name: /New Report/ })).toBeDefined();
  expect(registerTask).toHaveBeenLastCalledWith({
    id: 'New Report',
    name: 'New Report',
    version: '1.0.0',
    owner: 'Sales',
    trigger: 'MANUAL',
    complexityTier: 'SIMPLE',
    businessGoal: 'Save time.',
    successMetric: 'Faster',
  });
});

it('publishes a library and lists the changes', async () => {
  const publishLibrary = vi.fn(() => Promise.resolve(record({ title: 'Publish utils/csv' })));
  renderApp({
    ...developer,
    publishLibrary,
    listLibraries: () =>
      Promise.resolve([
        { category: 'utils', name: 'csv', hasDevelopmentFolder: true, versions: ['1.0.0'] },
      ]),
    listActions: () => Promise.resolve([record({ payload: '{ "status": "APPROVED" }' })]),
  });
  await press('Registry');
  const tab = await screen.findByRole('tab', { name: 'Shared libraries (1)' });
  fireEvent.mouseDown(tab);
  fireEvent.change(await screen.findByRole('combobox', { name: 'Kind of change' }), {
    target: { value: 'minor' },
  });
  await press('Publish');
  expect(await screen.findByText('Done: Publish utils/csv')).toBeDefined();
  expect(publishLibrary).toHaveBeenCalledWith('utils', 'csv', 'minor');

  await press('Changes');
  expect(await screen.findByText('Approve New Report')).toBeDefined();
  expect(screen.getByText('{ "status": "APPROVED" }')).toBeDefined();
});

const session: SessionDetail = {
  id: 's1',
  title: 'Fix the report',
  status: 'waiting',
  startedAt: '2026-12-21T12:00:00Z',
  updatedAt: '2026-12-21T12:00:00Z',
  entries: [
    { kind: 'user', text: 'Fix the report' },
    { kind: 'tool', id: 't', name: 'Bash', summary: 'npm test', state: 'running' },
  ],
  draft: '',
  requests: [
    {
      id: 'r1',
      tool: 'Bash',
      details: [{ label: 'Command', text: 'npm test' }],
      isCommand: true,
    },
  ],
  tokens: 1200,
};

it('starts a session, and passes on the answer to a permission question', async () => {
  let current = session;
  const startSession = vi.fn(() => Promise.resolve('s1'));
  const answerRequest = vi.fn(() => Promise.resolve());
  const getSession = () => Promise.resolve(current);
  renderApp({ ...developer, startSession, answerRequest, getSession });
  fireEvent.click(await screen.findByRole('button', { name: 'Sessions' }));
  expect(await screen.findByText(/signed in with your Pro plan/)).toBeDefined();

  const box = screen.getByLabelText('What do you want to do?');
  fireEvent.change(box, { target: { value: 'Fix the report' } });
  fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
  expect(startSession).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Start session' }));

  const question = await screen.findByRole('region', { name: 'Claude wants to run a command' });
  expect(startSession).toHaveBeenCalledWith('Fix the report', undefined);
  expect(question.textContent).toContain('npm test');
  expect(question.textContent).toContain('outside the workspace');
  expect(answerRequest).not.toHaveBeenCalled();
  fireEvent.click(within(question).getByRole('button', { name: 'Don’t allow' }));
  await vi.waitFor(() => expect(answerRequest).toHaveBeenCalledWith('s1', 'r1', false));

  current = { ...session, status: 'idle', requests: [], entries: [{ kind: 'claude', text: 'OK' }] };
  act(() => sessionChanged('s1'));
  expect(await screen.findByLabelText('Reply')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull();
});

it('says when the system keeps a command inside the workspace', async () => {
  const requests = session.requests.map((request) => ({ ...request, isConfined: true }));
  renderApp({
    ...developer,
    startSession: () => Promise.resolve('s1'),
    getSession: () => Promise.resolve({ ...session, requests }),
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Sessions' }));
  const box = await screen.findByLabelText('What do you want to do?');
  fireEvent.change(box, { target: { value: 'Fix the report' } });
  fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
  const question = await screen.findByRole('region', { name: 'Claude wants to run a command' });
  expect(question.textContent).toContain('keeps this command inside the workspace');
});

it.each([
  ['install', { supported: false }, /claude.ai\/install.sh/],
  ['update', { path: '/c', version: '1.0.0', supported: false }, /claude update/],
  ['sign in', { path: '/c', version: '9.0.0', supported: true }, /claude auth login/],
])('explains how to %s, and offers no session until then', async (_step, claude, command) => {
  renderApp({ ...developer, getClaude: () => Promise.resolve(claude) });
  fireEvent.click(await screen.findByRole('button', { name: 'Sessions' }));
  expect((await screen.findAllByText(command)).length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: 'Start session' })).toBeNull();
});

describe('the tools page', () => {
  const open = async (api: Partial<Window['gaf']> = {}) => {
    renderApp({ ...developer, ...api });
    fireEvent.click(await screen.findByRole('button', { name: 'Tools' }));
  };
  const tool = (name: string) => screen.findByRole('region', { name });

  it('shows what is installed, and doesn’t alarm about optional tools', async () => {
    await open();
    expect(await screen.findByText('Everything this workspace needs is ready.')).toBeDefined();
    expect((await tool('Node.js')).textContent).toMatch(/Ready.*Needed.*24\.0\.0.*\/bin\/node/);
    expect((await tool('Claude Code')).textContent).toMatch(/Ready.*Pro plan/);
    expect((await tool('Git')).textContent).toMatch(/Ready.*Optional.*2\.50\.1/);
    expect((await tool('Python')).textContent).toMatch(/Not installed.*Optional/);
  });

  it('names what is missing, and checks again', async () => {
    const getNode = vi.fn(() => Promise.resolve({ supported: false, problem: 'Not found' }));
    const getClaude = () => Promise.resolve({ path: '/c', version: '9.0.0', supported: true });
    await open({ getNode, getClaude });
    expect(await screen.findByText('Needs your attention: Node.js, Claude Code.')).toBeDefined();
    expect((await tool('Node.js')).textContent).toMatch(/Not installed.*nodejs\.org/);
    expect((await tool('Claude Code')).textContent).toMatch(/Not signed in.*claude auth login/);
    getNode.mockResolvedValue({ supported: true, path: '/n', version: '24.0.0' } as never);
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Needs your attention: Claude Code.')).toBeDefined();
  });

  it('says that the app can’t run Python tasks', async () => {
    const python = { path: '/bin/python3', version: '3.13.1' };
    await open({ getTools: () => Promise.resolve({ git: {}, python, runtime: 'python' }) });
    expect((await tool('Python')).textContent).toMatch(/Ready.*Needed.*can’t run Python tasks/);
  });
});

it('warns that an API key is billed', async () => {
  const payment = { kind: 'api-key', source: 'ANTHROPIC_API_KEY' } as const;
  const claude = { path: '/c', version: '9.0.0', supported: true, payment };
  renderApp({ ...developer, getClaude: () => Promise.resolve(claude) });
  fireEvent.click(await screen.findByRole('button', { name: 'Sessions' }));
  expect(await screen.findByText(/billed to that key/)).toBeDefined();
});

it('opens the session of a notification, and hides sessions in read-only mode', async () => {
  renderApp({ ...developer, getSession: () => Promise.resolve(session) });
  await screen.findByRole('table');
  act(() => openSession('s1'));
  expect(await screen.findByRole('heading', { name: 'Fix the report' })).toBeDefined();
  cleanup();
  renderApp();
  await screen.findByRole('table');
  expect(screen.queryByRole('button', { name: 'Sessions' })).toBeNull();
});

it('works on a task with Claude, and asks to approve a changed definition', async () => {
  const about = { id: 'New Report', name: 'New Report' };
  const finished: SessionDetail = { ...session, task: about, status: 'idle', requests: [] };
  const startSession = vi.fn(() => Promise.resolve('s1'));
  const approveDefinition = vi.fn(() => Promise.resolve());
  renderApp({
    ...developer,
    startSession,
    approveDefinition,
    getSession: () => Promise.resolve(finished),
    listSessions: () =>
      Promise.resolve({
        sessions: [finished, { ...finished, id: 's2', title: 'Other', task: undefined }],
        limits: [],
      } as never),
    getDefinitionChange: () =>
      Promise.resolve({ before: 'Goal\nList names', after: 'Goal\nCopy files' }),
  });
  fireEvent.click(await screen.findByRole('button', { name: 'New Report' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Work with Claude' }));
  // Only this task's sessions are listed.
  expect(await screen.findByRole('button', { name: /Fix the report/ })).toBeDefined();
  expect(screen.queryByRole('button', { name: /Other/ })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Review the task' }));
  expect(startSession).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
  const card = await screen.findByRole('region', { name: 'New definition' });
  expect(startSession).toHaveBeenCalledWith(
    expect.stringContaining('What does this task do'),
    'New Report',
  );
  expect(card.textContent).toContain('Removed: List names');
  expect(card.textContent).toContain('Added: Copy files');
  expect(approveDefinition).not.toHaveBeenCalled();
  fireEvent.click(within(card).getByRole('button', { name: 'Approve and continue' }));
  await vi.waitFor(() => expect(approveDefinition).toHaveBeenCalledWith('s1', 'Goal\nCopy files'));
});
