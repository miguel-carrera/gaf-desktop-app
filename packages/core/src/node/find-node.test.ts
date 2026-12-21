import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findNode } from './find-node';

it('finds the Node that runs this test through PATH', async () => {
  const PATH = path.dirname(process.execPath);
  const node = await findNode({ env: { ...process.env, PATH, Path: PATH } });
  expect(node).toEqual({
    path: process.execPath,
    version: process.versions.node,
    source: 'path',
    supported: true,
  });
});

// These use shell scripts as stand-ins for Node and the user's shell.
describe.skipIf(process.platform === 'win32')('search order', () => {
  let home: string;
  beforeEach(async () => (home = await mkdtemp(path.join(tmpdir(), 'gaf-node-'))));
  afterEach(() => rm(home, { recursive: true }));

  async function script(name: string, body: string): Promise<string> {
    const file = path.join(home, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `#!/bin/sh\n${body}\n`);
    await chmod(file, 0o755);
    return file;
  }
  const fakeNode = (folder: string, version: string) =>
    script(`${folder}/node`, `echo v${version}`);
  const search = (PATH: string, SHELL: string, savedPath?: string) =>
    findNode({ env: { PATH, SHELL }, platform: 'linux', home, savedPath });

  it('prefers the saved path', async () => {
    const saved = await fakeNode('saved', '20.1.0');
    const other = path.dirname(await fakeNode('other', '24.0.0'));
    expect(await search(other, '/bin/sh', saved)).toEqual({
      path: saved,
      version: '20.1.0',
      source: 'saved',
      supported: true,
    });
  });

  it('explains a saved path that stopped working, and finds another', async () => {
    const other = await fakeNode('other', '24.0.0');
    const node = await search(path.dirname(other), '/bin/sh', path.join(home, 'gone'));
    expect(node).toMatchObject({ path: other, source: 'path' });
    expect(node.problem).toContain("doesn't work");
  });

  it('asks the login shell when PATH has no Node, ignoring what its startup prints', async () => {
    const node = await fakeNode('nvm', '22.0.0');
    const shell = await script(
      'shell',
      `echo "Welcome! PATH=/wrong"\nPATH=${path.dirname(node)}:/bin; export PATH\neval "$4"`,
    );
    expect(await search('/nowhere', shell)).toMatchObject({ path: node, source: 'shell' });
  });

  it('skips a version that is too old', async () => {
    const old = path.dirname(await fakeNode('old', '16.20.0'));
    const good = await fakeNode('good', '22.0.0');
    expect(await search(`${old}:${path.dirname(good)}`, '/bin/sh')).toMatchObject({ path: good });
  });

  it('ignores programs that are not Node', async () => {
    const fake = path.dirname(await script('fake/node', 'echo hello'));
    const good = await fakeNode('good', '22.0.0');
    expect(await search(`${fake}:${path.dirname(good)}`, '/bin/sh')).toMatchObject({ path: good });
  });
});
