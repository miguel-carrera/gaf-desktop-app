import type { AppConfigState, IpcArgs, IpcChannel, IpcResult } from '@gaf/console-core/ipc';
import { app, ipcMain } from 'electron';
import { isSameOrigin } from './security';

/** Registers the handler for every channel in the IPC contract. */
export function registerIpcHandlers(rendererUrl: string, config: AppConfigState): void {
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
}
