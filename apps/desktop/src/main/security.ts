import type { AppMode, IpcChannel } from '@gaf/console-core/ipc';

/** The packaged UI is served from this origin instead of file://, which has broader privileges. */
export const APP_SCHEME = 'app';
export const APP_URL = `${APP_SCHEME}://console/index.html`;

const BASE_POLICY = {
  'default-src': "'none'",
  'script-src': "'self'",
  'style-src': "'self'",
  'img-src': "'self' data:",
  'font-src': "'self'",
  'connect-src': "'self'",
  'base-uri': "'none'",
  'form-action': "'none'",
  'frame-ancestors': "'none'",
  'object-src': "'none'",
};

function serializePolicy(policy: Record<string, string>): string {
  return Object.entries(policy)
    .map(([directive, value]) => `${directive} ${value}`)
    .join('; ');
}

export const PRODUCTION_CSP = serializePolicy(BASE_POLICY);

/** Vite's dev server needs inline scripts, inline styles, and a websocket for hot reload. */
export function developmentCsp(devServerUrl: string): string {
  return serializePolicy({
    ...BASE_POLICY,
    'script-src': "'self' 'unsafe-inline'",
    'style-src': "'self' 'unsafe-inline'",
    'connect-src': `'self' ws://${new URL(devServerUrl).host}`,
  });
}

/** True if both URLs have the same scheme and host. URL.origin is "null" for custom schemes. */
export function isSameOrigin(url: string, trustedUrl: string): boolean {
  if (!URL.canParse(url)) return false;
  const actual = new URL(url);
  const trusted = new URL(trustedUrl);
  return actual.protocol === trusted.protocol && actual.host === trusted.host;
}

const DEVELOPER_CHANNELS = ['actions:', 'claude:', 'sessions:', 'tools:', 'workspaces:create'];

/** Channels that change the workspace only work in developer mode, whatever the UI shows. */
export function isChannelAllowed(channel: IpcChannel, mode: AppMode): boolean {
  return mode === 'developer' || !DEVELOPER_CHANNELS.some((prefix) => channel.startsWith(prefix));
}
