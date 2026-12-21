import type { GafApi, IpcArgs, IpcChannel, IpcResult } from '@gaf/console-core/ipc';
import { contextBridge, ipcRenderer } from 'electron';

function invoke<C extends IpcChannel>(channel: C, ...args: IpcArgs<C>): Promise<IpcResult<C>> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcResult<C>>;
}

// Expose named methods only, never ipcRenderer itself.
const api: GafApi = {
  getAppInfo: () => invoke('app:get-info'),
  getConfig: () => invoke('app:get-config'),
};

contextBridge.exposeInMainWorld('gaf', api);
