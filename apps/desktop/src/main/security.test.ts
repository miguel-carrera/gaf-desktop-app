import { describe, expect, it } from 'vitest';
import {
  APP_URL,
  developmentCsp,
  isChannelAllowed,
  isSameOrigin,
  PRODUCTION_CSP,
} from './security';

describe('isSameOrigin', () => {
  it('accepts pages from the app origin', () => {
    expect(isSameOrigin('app://console/index.html#/tasks', APP_URL)).toBe(true);
  });

  it.each([
    'app://other/index.html',
    'https://console/index.html',
    'file:///index.html',
    'about:blank',
    '',
  ])('rejects %j', (url) => {
    expect(isSameOrigin(url, APP_URL)).toBe(false);
  });

  it('treats another localhost port as a different origin', () => {
    expect(isSameOrigin('http://localhost:9999/', 'http://localhost:5173/')).toBe(false);
  });
});

describe('content security policy', () => {
  it('allows no inline or evaluated code in production', () => {
    expect(PRODUCTION_CSP).not.toContain('unsafe');
    expect(PRODUCTION_CSP).toContain("default-src 'none'");
  });

  it('allows only the dev server websocket in development', () => {
    expect(developmentCsp('http://localhost:5173/')).toContain(
      "connect-src 'self' ws://localhost:5173;",
    );
  });
});

describe('isChannelAllowed', () => {
  it('allows changes to the workspace only in developer mode', () => {
    for (const channel of [
      'actions:advance',
      'claude:get',
      'sessions:start',
      'tools:get',
      'workspaces:create',
    ] as const) {
      expect(isChannelAllowed(channel, 'readonly')).toBe(false);
      expect(isChannelAllowed(channel, 'developer')).toBe(true);
    }
    expect(isChannelAllowed('runs:start', 'readonly')).toBe(true);
    expect(isChannelAllowed('workspaces:add', 'readonly')).toBe(true);
  });
});
