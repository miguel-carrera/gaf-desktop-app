import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findTools } from './find-tools';

let home: string;
beforeEach(async () => (home = await mkdtemp(path.join(tmpdir(), 'gaf-tools-'))));
afterEach(() => rm(home, { recursive: true, maxRetries: 5 }));

it.each([
  ['automation_runtime: python', 'python'],
  ['automation_runtime: nodejs', 'nodejs'],
  ['automation_runtime: other', undefined],
  ['a: [', undefined],
])('reads what the workspace uses for new tasks: %s', async (content, runtime) => {
  await writeFile(path.join(home, 'project-config.yaml'), content);
  expect((await findTools(home, { env: { PATH: '' } })).runtime).toBe(runtime);
});

// These use shell scripts as stand-ins for the programs and the user's shell.
describe.skipIf(process.platform === 'win32')('search', () => {
  async function script(name: string, body: string): Promise<string> {
    const file = path.join(home, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `#!/bin/sh\n${body}\n`);
    await chmod(file, 0o755);
    return file;
  }
  const search = (PATH: string, SHELL = '/bin/sh') =>
    findTools(home, { env: { PATH, SHELL }, platform: 'linux', home });

  it('finds the programs, and reads only their version numbers', async () => {
    const git = await script('bin/git', 'echo "git version 2.50.1 (Apple Git-155)"');
    const python = await script('bin/python3', 'echo "Python 3.13.1"');
    expect(await search(path.dirname(git))).toEqual({
      git: { path: git, version: '2.50.1', source: 'path' },
      python: { path: python, version: '3.13.1', source: 'path' },
    });
  });

  it('skips Python 2 and programs that don’t work', async () => {
    const old = path.dirname(await script('old/python', 'echo "Python 2.7.18"'));
    await script('old/git', 'exit 1');
    const python = await script('new/python', 'echo "Python 3.9.6"');
    const git = await script('new/git', 'echo "git version 2.40.0"');
    expect(await search(`${old}:${path.dirname(python)}`)).toMatchObject({
      git: { path: git },
      python: { path: python, version: '3.9.6' },
    });
  });

  it('asks the login shell, because an app opened from Finder has a short PATH', async () => {
    const git = await script('mine/git', 'echo "git version 2.40.0"');
    const shell = await script('shell', `PATH=${path.dirname(git)}:/bin; export PATH\neval "$4"`);
    expect((await search('/nowhere', shell)).git).toMatchObject({ path: git, source: 'shell' });
  });
});
