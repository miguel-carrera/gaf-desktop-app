import type { AppConfigState } from '@gaf/console-core/ipc';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';

const appInfo = {
  appVersion: '1.2.3',
  electronVersion: '45.0.0',
  nodeVersion: '24.0.0',
  platform: 'darwin',
};

function renderApp(
  getAppInfo: Window['gaf']['getAppInfo'],
  config: AppConfigState = { mode: 'readonly', file: '/config.json' },
) {
  // Only the calls that this screen makes.
  window.gaf = { getAppInfo, getConfig: () => Promise.resolve(config) } as Window['gaf'];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

it('shows the details returned by the main process', async () => {
  renderApp(() => Promise.resolve(appInfo));
  expect(await screen.findByText('1.2.3')).toBeDefined();
});

it('shows an error and recovers when the user tries again', async () => {
  const getAppInfo = vi
    .fn<Window['gaf']['getAppInfo']>()
    .mockRejectedValueOnce(new Error('no reply'))
    .mockResolvedValue(appInfo);
  renderApp(getAppInfo);

  expect((await screen.findByRole('alert')).textContent).toContain('no reply');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('1.2.3')).toBeDefined();
});

it('shows the active mode', async () => {
  renderApp(() => Promise.resolve(appInfo), { mode: 'developer', file: '/config.json' });
  expect(await screen.findByText('Developer mode')).toBeDefined();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('explains why a broken config file was not used', async () => {
  renderApp(() => Promise.resolve(appInfo), {
    mode: 'readonly',
    file: '/config.json',
    problem: 'The file is not valid JSON.',
  });
  expect(await screen.findByText('Read-only mode')).toBeDefined();
  expect(screen.getByRole('alert').textContent).toContain('not valid JSON');
});
