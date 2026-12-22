import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { canLockProduction, lockedCommand } from './production-lock';

describe.skipIf(!canLockProduction())('the production lock', () => {
  let library: string;
  const code = () => path.join(library, 'Production/task/run.js');
  const run = (command: string) => {
    const [program, args] = lockedCommand(library, '/bin/sh', ['-c', command]);
    return spawnSync(program, args, { cwd: library, encoding: 'utf8' }).status;
  };

  beforeEach(async () => {
    library = path.join(await mkdtemp(path.join(tmpdir(), 'gaf-lock-')), 'my "library"');
    await mkdir(path.join(library, 'Test/task'), { recursive: true });
    await mkdir(path.dirname(code()), { recursive: true });
    await writeFile(code(), 'original');
    await symlink(path.join(library, 'Production'), path.join(library, 'Test/link'));
  });
  afterEach(() => rm(path.dirname(library), { recursive: true }));

  it('leaves everything else writable', () => {
    expect(run('echo x > Test/task/run.js && echo x > new.txt && cat Production/task/run.js')).toBe(
      0,
    );
  });

  it.each([
    'echo x > Production/task/run.js',
    'echo x > production/task/run.js',
    'echo x > Production/new.js',
    'echo x > Test/link/task/run.js',
    'ln Production/task/run.js Test/hard',
    'rm -r Production/task',
    'mv Production Old',
    'mv "$PWD" "$PWD-2"',
    'mv "$(dirname "$PWD")" "$(dirname "$PWD")-2"',
    'nohup sh -c "echo x > Production/task/run.js"',
    'sandbox-exec -p "(version 1)(allow default)" sh -c "echo x > Production/task/run.js"',
  ])('refuses: %s', async (command) => {
    expect(run(command)).not.toBe(0);
    expect(await readFile(code(), 'utf8')).toBe('original');
  });
});

it.skipIf(!canLockProduction())(
  'also protects a production folder that doesn’t exist yet',
  async () => {
    const library = await mkdtemp(path.join(tmpdir(), 'gaf-lock-'));
    const [program, args] = lockedCommand(library, '/bin/mkdir', [
      path.join(library, 'Production'),
    ]);
    expect(spawnSync(program, args).status).not.toBe(0);
    await rm(library, { recursive: true });
  },
);
