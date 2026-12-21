import { pathToFileURL } from 'node:url';
import { resolveInside } from '@gaf/console-core';
import { net, protocol } from 'electron';
import { APP_SCHEME, APP_URL, isSameOrigin, PRODUCTION_CSP } from './security';

/** Must run before the app is ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/** Serves the built UI from `rendererDir`, and nothing outside it. */
export function serveApp(rendererDir: string): void {
  protocol.handle(APP_SCHEME, async (request) => {
    if (request.method !== 'GET' || !isSameOrigin(request.url, APP_URL)) {
      return new Response(null, { status: 403 });
    }

    let relativePath: string;
    try {
      relativePath = decodeURIComponent(new URL(request.url).pathname).slice(1);
    } catch {
      return new Response(null, { status: 400 });
    }
    const file = resolveInside(rendererDir, relativePath);
    if (!file) return new Response(null, { status: 403 });

    try {
      const response = await net.fetch(pathToFileURL(file).toString());
      const headers = new Headers(response.headers);
      headers.set('Content-Security-Policy', PRODUCTION_CSP);
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(response.body, { status: response.status, headers });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}
