import path from 'node:path';
import { ActionLog, loadConfig, RunManager, SettingsStore } from '@gaf/console-core';
import type { ChangeKind, IpcEvents, RunLink } from '@gaf/console-core/ipc';
import { app, BrowserWindow, session } from 'electron';
import { ActionService } from './action-service';
import { registerAppScheme, serveApp } from './app-protocol';
import { BackgroundMode } from './background';
import { registerIpcHandlers } from './ipc';
import { RunService } from './run-service';
import { WorkspaceService } from './workspace-service';
import { APP_URL, developmentCsp, isSameOrigin } from './security';

// electron-vite sets this in development. A packaged app always uses its own files.
const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];
const rendererUrl = devServerUrl ?? APP_URL;

function createWindow(link?: RunLink): void {
  const window = new BrowserWindow({
    title: 'GAF Console',
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    show: false,
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  window.once('ready-to-show', () => window.show());
  // The page reads the link when it starts; it can't receive messages before that.
  const url = new URL(rendererUrl);
  if (link) url.hash = new URLSearchParams({ ...link }).toString();
  void window.loadURL(url.href);
}

function sendToUi<E extends keyof IpcEvents>(event: E, data: IpcEvents[E]): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(event, data);
}

function showWindow(link?: RunLink): void {
  const [window] = BrowserWindow.getAllWindows();
  if (!window) return createWindow(link);
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function openRun(link: RunLink): void {
  if (BrowserWindow.getAllWindows().length > 0) sendToUi('run:open', link);
  showWindow(link);
}

function hardenSession(): void {
  const { defaultSession } = session;
  defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  defaultSession.setPermissionCheckHandler(() => false);

  if (devServerUrl) {
    const csp = developmentCsp(devServerUrl);
    defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] },
      });
    });
  }
}

registerAppScheme();

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.on('will-frame-navigate', (event) => {
    if (!isSameOrigin(event.url, rendererUrl)) event.preventDefault();
  });
});

app.setAppUserModelId('com.gitarius.gaf-console');

// Two copies of the app wouldn't know about each other's runs, so a second one shows the first.
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();

void app.whenReady().then(async () => {
  if (!isFirstInstance) return;
  // Read once at startup: changing the mode takes effect after a restart.
  const userData = app.getPath('userData');
  const config = await loadConfig(path.join(userData, 'config.json'));
  const settings = await SettingsStore.open(path.join(userData, 'settings.json'));

  const notifyWorkspaceChanged = (kinds: ChangeKind[]) => sendToUi('workspace:changed', kinds);
  const manager = await RunManager.open(path.join(userData, 'runs'), {
    onOutput: (runId) => sendToUi('run:output', runId),
    onChange: (run) => {
      notifyWorkspaceChanged(['runs', 'tasks']);
      background.update();
      if (!run.isAlive) void runs.notifyIfFailed(run);
    },
  });
  const workspaces = new WorkspaceService(settings, manager, notifyWorkspaceChanged);
  const runs = new RunService(manager, workspaces, config.mode, openRun);
  const actionLog = new ActionLog(path.join(userData, 'actions.jsonl'));
  const actions = new ActionService(actionLog, workspaces, manager, () =>
    notifyWorkspaceChanged(['tasks']),
  );
  const background = new BackgroundMode(manager, () => showWindow());

  hardenSession();
  serveApp(path.join(import.meta.dirname, '../renderer'));
  registerIpcHandlers(rendererUrl, config, workspaces, runs, actions);
  createWindow();

  app.on('activate', () => showWindow());
  app.on('second-instance', () => showWindow());
  app.on('browser-window-created', () => background.update());
  // On Windows and Linux, closing the window quits the app unless a task is running.
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && manager.active.length === 0) app.quit();
    else background.update();
  });
});
