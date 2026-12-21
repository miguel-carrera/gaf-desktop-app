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

/**
 * What the user can do:
 * - readonly: view everything and run tasks
 * - developer: also create, change, and deploy tasks
 */
export type AppMode = 'readonly' | 'developer';

export interface AppConfigState {
  mode: AppMode;
  /** Full path of the config file. */
  file: string;
  /** Why the config file couldn't be used. If set, `mode` is the read-only default. */
  problem?: string;
}

/** Every IPC channel, with its arguments and result. */
export interface IpcContract {
  'app:get-info': { args: []; result: AppInfo };
  'app:get-config': { args: []; result: AppConfigState };
}

export type IpcChannel = keyof IpcContract;
export type IpcArgs<C extends IpcChannel> = IpcContract[C]['args'];
export type IpcResult<C extends IpcChannel> = IpcContract[C]['result'];

/** The API that the preload exposes to the UI as `window.gaf`. */
export interface GafApi {
  getAppInfo(): Promise<AppInfo>;
  getConfig(): Promise<AppConfigState>;
}
