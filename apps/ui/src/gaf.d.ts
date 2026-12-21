import type { GafApi } from '@gaf/console-core/ipc';

declare global {
  interface Window {
    /** Set by the preload script in apps/desktop. */
    gaf: GafApi;
  }
}
