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

function renderApp(getAppInfo: Window['gaf']['getAppInfo']) {
  window.gaf = { getAppInfo };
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
