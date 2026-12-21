import path from 'node:path';
import { loadConfig, SettingsStore } from '@gaf/console-core';
import type { IpcEvents } from '@gaf/console-core/ipc';
import { app, BrowserWindow, session } from 'electron';
import { registerAppScheme, serveApp } from './app-protocol';
import { registerIpcHandlers } from './ipc';
import { WorkspaceService } from './workspace-service';
import { APP_URL, developmentCsp, isSameOrigin } from './security';

// electron-vite sets this in development. A packaged app always uses its own files.
const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];
const rendererUrl = devServerUrl ?? APP_URL;

function createWindow(): void {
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
  void window.loadURL(rendererUrl);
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

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

void app.whenReady().then(async () => {
  // Read once at startup: changing the mode takes effect after a restart.
  const userData = app.getPath('userData');
  const config = await loadConfig(path.join(userData, 'config.json'));
  const settings = await SettingsStore.open(path.join(userData, 'settings.json'));
  const workspaces = new WorkspaceService(settings, (kinds) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send('workspace:changed' satisfies keyof IpcEvents, kinds);
    }
  });

  hardenSession();
  serveApp(path.join(import.meta.dirname, '../renderer'));
  registerIpcHandlers(rendererUrl, config, workspaces);
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
