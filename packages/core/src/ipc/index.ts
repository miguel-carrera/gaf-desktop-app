/**
 * The contract between the UI and the main process.
 * The UI and the sandboxed preload import this file, so it must not use Node or Electron.
 */

export interface AppInfo {
  appVersion: string;
  electronVersion: string;
  nodeVersion: string;
  platform: string;
}

/** Every IPC channel, with its arguments and result. */
export interface IpcContract {
  'app:get-info': { args: []; result: AppInfo };
}

export type IpcChannel = keyof IpcContract;
export type IpcArgs<C extends IpcChannel> = IpcContract[C]['args'];
export type IpcResult<C extends IpcChannel> = IpcContract[C]['result'];

/** The API that the preload exposes to the UI as `window.gaf`. */
export interface GafApi {
  getAppInfo(): Promise<AppInfo>;
}
