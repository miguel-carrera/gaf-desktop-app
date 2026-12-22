import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { canConfine, confinedCommand, type Confinement, isReachable } from './confinement';

let home: string;
let library: string;
let brain: string;
let limits: Confinement;
const inHome = (name: string) => path.join(home, name);

async function write(file: string, content = 'original'): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'gaf-limits-'));
  library = inHome('Projects/my "library"');
  brain = inHome('Projects/brain');
  limits = {
    libraryPath: library,
    brainPath: brain,
    pluginPath: inHome('plugin'),
    env: { PATH: `/usr/bin:/bin:${inHome('tools/bin')}` },
    home,
    temporary: [inHome('tmp')],
  };
  await Promise.all([
    write(path.join(library, 'Production/task/run.js')),
    write(path.join(library, 'Test/task/run.js')),
    write(path.join(brain, 'task-registry/task-catalog.yaml')),
    write(path.join(brain, 'notes.md')),
    write(path.join(library, 'shared/clients/shop/config.json'), '{"key":"secret"}'),
    write(path.join(library, 'shared/clients/shop/config.example.json')),
    write(path.join(library, 'shared/clients/shop/node_modules/a/config.json')),
    write(inHome('plugin/skill.md')),
    write(inHome('tools/bin/tool')),
    write(inHome('tools/secret')),
    write(inHome('tmp/file')),
    write(inHome('.ssh/key')),
    write(inHome('.claude/settings.json')),
    write(inHome('.claude/projects/chat')),
    write(inHome('Projects/package.json')),
    write(inHome('Projects/other/file')),
  ]);
  await symlink(path.join(library, 'Production'), path.join(library, 'Test/link'));
  await symlink(inHome('.ssh'), path.join(library, 'Test/keys'));
});
afterEach(() => rm(home, { recursive: true, maxRetries: 5 }));

describe.skipIf(!canConfine())('the limits of the system', () => {
  /** Runs a command the way Claude Code does: as a program that `program` starts. */
  const run = (command: string, program = '/bin/sh') => {
    const [file, args] = confinedCommand(limits, program, ['-c', command]);
    return spawnSync(file, args, { cwd: library, encoding: 'utf8', env: { HOME: home } });
  };

  it.each([
    'echo x > Test/task/run.js && echo x > new.txt',
    'cat Production/task/run.js ../brain/notes.md ../brain/task-registry/task-catalog.yaml',
    'echo x > ../brain/notes.md',
    'cat ~/plugin/skill.md ~/tools/bin/tool ../package.json /etc/hosts',
    'echo x > ~/tmp/new && cat ~/tmp/new && echo x > /dev/null',
    'mkdir -p ~/.npm/_cacache && echo x > ~/.npm/_cacache/file',
    'ls && pwd && /usr/bin/true',
  ])('allows: %s', (command) => {
    expect(run(command)).toMatchObject({ status: 0, stderr: '' });
  });

  it.each([
    'echo x > Production/task/run.js',
    'echo x > production/task/run.js',
    'echo x > Test/link/task/run.js',
    'ln Production/task/run.js Test/hard',
    'rm -r Production/task',
    'mv Production Old',
    'mv "$PWD" "$PWD-2"',
    'mv "$(dirname "$PWD")" "$(dirname "$PWD")-2"',
    'nohup sh -c "echo x > Production/task/run.js"',
    'sandbox-exec -p "(version 1)(allow default)" sh -c "echo x > Production/task/run.js"',
    'echo x > ../brain/task-registry/task-catalog.yaml',
    'mv ../brain ../brain-2',
    'echo x > ../other/file',
    'echo x > ~/.zshrc',
    'mkdir -p ~/Library/LaunchAgents',
    'echo x > ~/.claude/settings.json',
    'mkdir -p ~/.claude/hooks',
  ])('refuses the change: %s', async (command) => {
    expect(run(command).status).not.toBe(0);
    const files = [
      path.join(library, 'Production/task/run.js'),
      path.join(brain, 'task-registry/task-catalog.yaml'),
      inHome('Projects/other/file'),
      inHome('.claude/settings.json'),
    ];
    for (const file of files) expect(await readFile(file, 'utf8')).toBe('original');
    expect(existsSync(inHome('.zshrc'))).toBe(false);
  });

  it.each([
    'cat ~/.ssh/key',
    'cat Test/keys/key',
    'cat ../other/file',
    'cat ~/tools/secret',
    'cat ~/.claude/projects/chat',
    'cp ~/.ssh/key Test/copy',
    'ln ~/.ssh/key Test/hard && cat Test/hard',
    'ls ~',
  ])('refuses to read: %s', (command) => {
    const { status, stdout } = run(command, '/bin/zsh');
    expect(status).not.toBe(0);
    expect(stdout).toBe('');
  });

  describe('the config files of the shared clients', () => {
    const config = 'shared/clients/shop/config.json';
    const withNode = (command: string) => {
      limits.env = { PATH: path.dirname(process.execPath) };
      return run(command.replaceAll('NODE', `'${process.execPath}'`));
    };

    it.each([
      `cat ${config}`,
      'cat shared/clients/shop/CONFIG.JSON',
      `cp ${config} copy.json && cat copy.json`,
      `cp -c ${config} copy.json && cat copy.json`,
      `ln ${config} copy.json && cat copy.json`,
      `ln -s ${config} link.json && cat link.json`,
      `mv ${config} copy.json && cat copy.json`,
      'mv shared/clients/shop shop && cat shop/config.json',
      'mv shared other && cat other/clients/shop/config.json',
      'grep -r secret shared',
      `tar -cf - ${config} | grep -a secret`,
    ])('can’t be opened with: %s', async (command) => {
      const { status, stdout } = withNode(command);
      expect(status).not.toBe(0);
      expect(stdout).not.toContain('secret');
      expect(await readFile(path.join(library, config), 'utf8')).toBe('{"key":"secret"}');
    });

    it('can’t be copied together with their folder', () => {
      const clone = (folder: string) =>
        withNode(
          `/usr/bin/perl -e 'my ($from, $to) = ("${folder}", "copy"); exit(syscall(462, -2, $from, -2, $to, 0) == 0 ? 0 : 1)'`,
        ).status;
      expect(clone('Test/task')).toBe(0);
      rmSync(path.join(library, 'copy'), { recursive: true });
      expect(clone('shared/clients/shop')).not.toBe(0);
      expect(clone('shared')).not.toBe(0);
    });

    it('can be read by a task, but not changed', () => {
      const read = `NODE -p 'JSON.parse(fs.readFileSync("${config}", "utf8")).key.length'`;
      expect(withNode(read)).toMatchObject({ status: 0, stdout: '6\n' });
      expect(withNode(`echo x > ${config}`).status).not.toBe(0);
      expect(withNode(`NODE -e 'fs.writeFileSync("${config}", "x")'`).status).not.toBe(0);
      expect(withNode('echo x > shared/clients/new.json').status).toBe(0);
    });

    it('don’t include other files', () => {
      const files = ['config.example.json', 'node_modules/a/config.json'];
      const command = `cat ${files.map((file) => `shared/clients/shop/${file}`).join(' ')}`;
      expect(run(command)).toMatchObject({ status: 0, stdout: 'originaloriginal' });
      expect(run('echo x > shared/clients/shop/index.js').status).toBe(0);
    });
  });

  it('gives Claude Code only its own files on top, because its commands can start it', () => {
    // A copy, because the system's own programs can't be told apart by their path alone.
    const claude = inHome('claude');
    copyFileSync(process.execPath, claude);
    chmodSync(claude, 0o755);
    const read = (file: string) => {
      const script = `process.stdout.write(require('fs').readFileSync(${JSON.stringify(file)}))`;
      const [program, args] = confinedCommand(limits, claude, ['-e', script]);
      return spawnSync(program, args, { cwd: library, encoding: 'utf8' }).stdout;
    };
    expect(read(inHome('.claude/projects/chat'))).toBe('original');
    expect(read(inHome('.ssh/key'))).toBe('');
  });

  it('protects a production folder that doesn’t exist yet', async () => {
    await rm(path.join(library, 'Production'), { recursive: true });
    expect(run('mkdir Production').status).not.toBe(0);
  });
});

it.skipIf(!canConfine()).each([
  ['Projects/brain/notes.md', true, true],
  ['Projects/other/file', false, false],
  ['.ssh/key', false, false],
  ['plugin/skill.md', true, false],
  ['tmp/file', true, true],
  ['.claude/projects/chat', true, true],
])('knows before asking whether %s can be read or changed', (name, canRead, canChange) => {
  expect(isReachable(limits, inHome(name), false)).toBe(canRead);
  expect(isReachable(limits, inHome(name), true)).toBe(canChange);
});
