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
  createWorkspace: (workspace) => invoke('workspaces:create', workspace),
  removeWorkspace: (id) => invoke('workspaces:remove', id),
  activateWorkspace: (id) => invoke('workspaces:activate', id),

  listTasks: () => invoke('tasks:list'),
  getTask: (taskId) => invoke('tasks:get', taskId),
  listRuns: (filter) => invoke('runs:list', filter),
  startRun: (taskId, environment, values) => invoke('runs:start', taskId, environment, values),
  stopRun: (runId) => invoke('runs:stop', runId),
  getRunOutput: (runId) => invoke('runs:output', runId),
  onRunOutput: (callback) => subscribe('run:output', callback),
  onOpenRun: (callback) => subscribe('run:open', callback),
  listFiles: (taskId) => invoke('files:list', taskId),
  chooseFiles: () => invoke('files:choose'),
  listNewTaskFiles: (taskId) => invoke('files:list-new', taskId),
  addFiles: (taskId, environment, folder) => invoke('files:add', taskId, environment, folder),
  openFilesFolder: (taskId, environment, kind, folder) =>
    invoke('files:open-folder', taskId, environment, kind, folder),
  getRegistry: () => invoke('registry:get'),
  listLibraries: () => invoke('libraries:list'),
  listActions: () => invoke('actions:list'),
  registerTask: (task) => invoke('actions:register', task),
  advanceTask: (taskId, status) => invoke('actions:advance', taskId, status),
  cancelUpdate: (taskId) => invoke('actions:cancel-update', taskId),
  publishLibrary: (category, name, bump) => invoke('actions:publish', category, name, bump),
  getClaude: () => invoke('claude:get'),
  chooseClaude: () => invoke('claude:choose'),
  listSessions: () => invoke('sessions:list'),
  getSession: (id) => invoke('sessions:get', id),
  startSession: (message, taskId) => invoke('sessions:start', message, taskId),
  createTask: (task) => invoke('sessions:create-task', task),
  getValidation: (taskId) => invoke('sessions:validation', taskId),
  getDefinitionChange: (id) => invoke('sessions:definition', id),
  approveDefinition: (id, definition) => invoke('sessions:approve-definition', id, definition),
  sendToSession: (id, message) => invoke('sessions:send', id, message),
  answerRequest: (id, requestId, allow) => invoke('sessions:answer', id, requestId, allow),
  stopSession: (id) => invoke('sessions:stop', id),
  onSessionChanged: (callback) => subscribe('session:changed', callback),
  onOpenSession: (callback) => subscribe('session:open', callback),
  onWorkspaceChanged: (callback) => subscribe('workspace:changed', callback),

  getTools: () => invoke('tools:get'),
  getNode: () => invoke('node:get'),
  chooseNode: () => invoke('node:choose'),
};

contextBridge.exposeInMainWorld('gaf', api);
