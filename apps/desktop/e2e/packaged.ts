/**
 * Checks that a packaged app starts: node e2e/packaged.ts <path of the program>
 *
 * Playwright's Electron support can't be used, because packaged apps refuse the Node debugger.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '@playwright/test';

const program = process.argv[2];
if (!program) throw new Error('Usage: node e2e/packaged.ts <path of the program>');

const profile = await mkdtemp(path.join(tmpdir(), 'gaf-packaged-'));
const app = spawn(program, [`--user-data-dir=${profile}`, '--remote-debugging-port=0'], {
  stdio: 'ignore',
});

async function retry<T>(what: string, attempt: () => T | Promise<T>): Promise<NonNullable<T>> {
  for (const end = Date.now() + 30_000; Date.now() < end; await delay(200)) {
    if (app.exitCode !== null) throw new Error(`The app closed with code ${app.exitCode}.`);
    const result = await Promise.resolve(attempt()).catch(() => undefined);
    if (result !== undefined && result !== null) return result;
  }
  throw new Error(`Timed out waiting for ${what}.`);
}

try {
  const port = await retry('the app', async () => {
    const [value] = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
    return value || undefined;
  });
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const page = await retry('the window', () => browser.contexts()[0]?.pages()[0]);
  await page.getByText('Welcome to GAF Console').waitFor();
  await page.getByText(/^Tasks run with Node/).waitFor();
  const config = await readFile(path.join(profile, 'config.json'), 'utf8');
  if (!config.includes('"readonly"')) throw new Error(`Unexpected config: ${config}`);
  await browser.close();
  console.log('The packaged app works.');
} finally {
  if (app.exitCode === null) {
    const closed = new Promise((resolve) => app.once('exit', resolve));
    app.kill();
    await closed;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
