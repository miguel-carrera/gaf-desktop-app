import type { ChangeKind, TaskSummary, WorkspaceState } from '@gaf/console-core/ipc';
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
  return rows.map((row) => row.querySelector('p')?.textContent);
};

afterEach(cleanup);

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
