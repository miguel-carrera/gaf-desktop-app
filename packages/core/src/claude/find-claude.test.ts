import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claudeEnvironment, findClaude } from './find-claude';

it('keeps the user’s sign-in variables, but not those of a session around the app', () => {
  const user = { PATH: '/bin', ANTHROPIC_API_KEY: 'key', CLAUDE_CODE_USE_BEDROCK: '1' };
  expect(claudeEnvironment({ ...user, ELECTRON_RUN_AS_NODE: '1' })).toEqual(user);
  expect(claudeEnvironment({ ...user, CLAUDECODE: '1' })).toEqual({ PATH: '/bin' });
});

// These use shell scripts as stand-ins for Claude Code.
describe.skipIf(process.platform === 'win32')('findClaude', () => {
  let home: string;
  beforeEach(async () => (home = await mkdtemp(path.join(tmpdir(), 'gaf-claude-'))));
  afterEach(() => rm(home, { recursive: true }));

  async function fake(folder: string, status: object, version = '9.1.0', exitCode = 0) {
    const file = path.join(home, folder, 'claude');
    await mkdir(path.dirname(file), { recursive: true });
    const script = `#!/bin/sh
if [ "$1" = --version ]; then echo '${version} (Claude Code)'; exit; fi
echo '${JSON.stringify(status)}'; exit ${exitCode}`;
    await writeFile(file, script);
    await chmod(file, 0o755);
    return file;
  }
  const find = (savedPath?: string) =>
    findClaude({ env: { PATH: '/nowhere', SHELL: '/bin/sh' }, platform: 'linux', home, savedPath });

  it('finds the native install and the plan', async () => {
    const status = { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'pro' };
    const file = await fake('.local/bin', status);
    expect(await find()).toEqual({
      path: file,
      version: '9.1.0',
      source: 'common',
      supported: true,
      payment: { kind: 'plan', plan: 'pro' },
    });
  });

  it.each([
    [
      { loggedIn: true, authMethod: 'api_key', apiKeySource: 'ANTHROPIC_API_KEY' },
      { kind: 'api-key', source: 'ANTHROPIC_API_KEY' },
    ],
    [
      { loggedIn: true, authMethod: 'third_party', apiProvider: 'bedrock' },
      { kind: 'provider', provider: 'bedrock' },
    ],
    [{ loggedIn: true, authMethod: 'new' }, { kind: 'unknown' }],
  ])('says who pays: %j', async (status, payment) => {
    await fake('.local/bin', status);
    expect((await find()).payment).toEqual(payment);
  });

  it('reports that nobody is signed in', async () => {
    await fake('.local/bin', { loggedIn: false, authMethod: 'none' }, '9.1.0', 1);
    const claude = await find();
    expect(claude.supported).toBe(true);
    expect(claude.payment).toBeUndefined();
    expect(claude.problem).toBeUndefined();
  });

  it('prefers the saved path, and explains one that doesn’t work', async () => {
    const saved = await fake('saved', { loggedIn: false });
    await fake('.local/bin', { loggedIn: false });
    expect(await find(saved)).toMatchObject({ path: saved, source: 'saved' });
    const other = await find(path.join(home, 'gone'));
    expect(other).toMatchObject({ source: 'common' });
    expect(other.problem).toContain('doesn’t work');
  });

  it('refuses a version that is too old', async () => {
    await fake('.local/bin', { loggedIn: true }, '2.0.9');
    const claude = await find();
    expect(claude).toMatchObject({ supported: false, version: '2.0.9' });
    expect(claude.problem).toContain('too old');
  });
});
