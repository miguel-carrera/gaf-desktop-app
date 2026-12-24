import type { AppConfigState, IpcArgs, IpcChannel, IpcResult } from '@gaf/console-core/ipc';
import { findNode, findTools } from '@gaf/console-core';
import { app, dialog, ipcMain } from 'electron';
import type { ActionService } from './action-service';
import type { FileService } from './file-service';
import { isChannelAllowed, isSameOrigin } from './security';
import type { RunService } from './run-service';
import type { SessionService } from './session-service';
import type { WorkspaceService } from './workspace-service';

/** Registers the handler for every channel in the IPC contract. */
export function registerIpcHandlers(
  rendererUrl: string,
  config: AppConfigState,
  workspaces: WorkspaceService,
  runs: RunService,
  actions: ActionService,
  sessions: SessionService,
  files: FileService,
): void {
  function handle<C extends IpcChannel>(
    channel: C,
    handler: (...args: IpcArgs<C>) => IpcResult<C> | Promise<IpcResult<C>>,
  ): void {
    ipcMain.handle(channel, (event, ...args) => {
      // Only the app's own top-level page may call the main process.
      const frame = event.senderFrame;
      if (!frame || frame.parent || !isSameOrigin(frame.url, rendererUrl)) {
        throw new Error(`Blocked IPC call to ${channel} from an untrusted page`);
      }
      if (!isChannelAllowed(channel, config.mode)) {
        throw new Error('This is only available in developer mode.');
      }
      return handler(...(args as IpcArgs<C>));
    });
  }

  handle('app:get-info', () => ({
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    nodeVersion: process.versions.node,
    platform: process.platform,
  }));
  handle('app:get-config', () => config);

  handle('workspaces:get', () => workspaces.state);
  handle('workspaces:choose-folder', async () => {
    const { filePaths } = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return filePaths[0] ?? null;
  });
  handle('workspaces:add', (workspace) => workspaces.add(workspace));
  handle('workspaces:create', (workspace) => workspaces.create(workspace));
  handle('workspaces:remove', (id) => workspaces.remove(id));
  handle('workspaces:activate', (id) => workspaces.activate(id));

  handle('tasks:list', () => workspaces.adapter.listTasks());
  handle('tasks:get', (taskId) => workspaces.adapter.getTask(taskId));
  handle('runs:list', (filter) => workspaces.adapter.listRuns(filter));
  handle('runs:start', (taskId, environment, values) => runs.start(taskId, environment, values));
  handle('runs:stop', (runId) => runs.stop(runId));
  handle('runs:output', (runId) => runs.manager.output(runId));
  handle('files:list', (taskId) => files.list(taskId));
  handle('files:choose', () => files.choose());
  handle('files:list-new', (taskId) => files.listNew(taskId));
  handle('files:add', (taskId, environment, folder) => files.add(taskId, environment, folder));
  handle('files:open-folder', (taskId, environment, kind, folder) =>
    files.openFolder(taskId, environment, kind, folder),
  );
  handle('registry:get', () => workspaces.adapter.getRegistry());
  handle('libraries:list', () => workspaces.adapter.listLibraries());

  handle('actions:list', () => actions.list());
  handle('actions:register', (task) => actions.register(task));
  handle('actions:advance', (taskId, status) => actions.advance(taskId, status));
  handle('actions:cancel-update', (taskId) => actions.cancelUpdate(taskId));
  handle('actions:publish', (category, name, bump) => actions.publish(category, name, bump));

  handle('claude:get', () => sessions.findClaude());
  handle('claude:choose', () => sessions.chooseClaude());
  handle('sessions:list', () => sessions.list());
  handle('sessions:get', (id) => sessions.manager.get(id));
  handle('sessions:start', (message, taskId) => sessions.start(message, taskId));
  handle('sessions:create-task', (task) => sessions.createTask(task));
  handle('sessions:validation', (taskId) => actions.validation(taskId));
  handle('sessions:definition', (id) => sessions.manager.sessionDefinitionChange(id));
  handle('sessions:approve-definition', (id, definition) =>
    sessions.approveDefinition(id, definition),
  );
  handle('sessions:send', (id, message) => sessions.send(id, message));
  handle('sessions:answer', (id, requestId, allow) =>
    // Anything but a clear yes is a no.
    sessions.manager.answer(id, requestId, allow === true),
  );
  handle('sessions:stop', (id) => sessions.manager.stop(id));

  const { settings } = workspaces;
  handle('tools:get', () => findTools(workspaces.active.brainPath));
  handle('node:get', () => findNode({ savedPath: settings.settings.nodePath }));
  handle('node:choose', async () => {
    const { filePaths } = await dialog.showOpenDialog({
      properties: ['openFile', 'showHiddenFiles'],
    });
    const chosen = filePaths[0];
    const node = await findNode({ savedPath: chosen ?? settings.settings.nodePath });
    // Remember the choice only if it works. Otherwise the result explains the problem.
    if (chosen && node.source === 'saved') await settings.setNodePath(chosen);
    return node;
  });
}
