import type { GafApi, IpcArgs, IpcChannel, IpcEvents, IpcResult } from '@gaf/console-core/ipc';
import { contextBridge, ipcRenderer } from 'electron';

function invoke<C extends IpcChannel>(channel: C, ...args: IpcArgs<C>): Promise<IpcResult<C>> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcResult<C>>;
}

function subscribe<E extends keyof IpcEvents>(
  event: E,
  callback: (data: IpcEvents[E]) => void,
): () => void {
  const listener = (_event: unknown, data: IpcEvents[E]) => callback(data);
  ipcRenderer.on(event, listener);
  return () => void ipcRenderer.off(event, listener);
}

// Expose named methods only, never ipcRenderer itself.
const api: GafApi = {
  getAppInfo: () => invoke('app:get-info'),
  getConfig: () => invoke('app:get-config'),

  getWorkspaces: () => invoke('workspaces:get'),
  chooseFolder: () => invoke('workspaces:choose-folder'),
  addWorkspace: (workspace) => invoke('workspaces:add', workspace),
  removeWorkspace: (id) => invoke('workspaces:remove', id),
  activateWorkspace: (id) => invoke('workspaces:activate', id),

  listTasks: () => invoke('tasks:list'),
  getTask: (taskId) => invoke('tasks:get', taskId),
  listRuns: (filter) => invoke('runs:list', filter),
  startRun: (taskId, environment) => invoke('runs:start', taskId, environment),
  stopRun: (runId) => invoke('runs:stop', runId),
  getRunOutput: (runId) => invoke('runs:output', runId),
  onRunOutput: (callback) => subscribe('run:output', callback),
  onOpenRun: (callback) => subscribe('run:open', callback),
  getRegistry: () => invoke('registry:get'),
  listLibraries: () => invoke('libraries:list'),
  listActions: () => invoke('actions:list'),
  registerTask: (task) => invoke('actions:register', task),
  advanceTask: (taskId, status) => invoke('actions:advance', taskId, status),
  publishLibrary: (category, name, bump) => invoke('actions:publish', category, name, bump),
  onWorkspaceChanged: (callback) => subscribe('workspace:changed', callback),

  getNode: () => invoke('node:get'),
  chooseNode: () => invoke('node:choose'),
};

contextBridge.exposeInMainWorld('gaf', api);
