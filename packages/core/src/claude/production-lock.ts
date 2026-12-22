import { spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Options } from '@anthropic-ai/claude-agent-sdk';

type Spawner = NonNullable<Options['spawnClaudeCodeProcess']>;

const SANDBOX = '/usr/bin/sandbox-exec';

/** Whether this system can stop a program, and everything it starts, from writing to a folder. */
export const canLockProduction = (): boolean =>
  process.platform === 'darwin' && existsSync(SANDBOX);

/** The real path of a file, even if the last parts of it don't exist yet. */
export function realPath(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    const parent = path.dirname(file);
    return parent === file ? file : path.join(realPath(parent), path.basename(file));
  }
}

/** The command that starts a program which can't change the production code in any way. */
export function lockedCommand(
  libraryPath: string,
  command: string,
  args: string[],
): [command: string, args: string[]] {
  const library = realPath(libraryPath);
  const folder = path.join(library, 'Production');
  // Renaming a parent folder would move the production code out of the locked path.
  const parents: string[] = [];
  for (let parent = library; parent !== path.dirname(parent); parent = path.dirname(parent)) {
    parents.push(parent);
  }
  const locked = [folder, realPath(folder)];
  const rules = [
    ...locked.map((_, index) => `(subpath (param "LOCKED${index}"))`),
    ...parents.map((_, index) => `(literal (param "PARENT${index}"))`),
  ];
  return [
    SANDBOX,
    [
      ...locked.flatMap((value, index) => ['-D', `LOCKED${index}=${value}`]),
      ...parents.flatMap((value, index) => ['-D', `PARENT${index}=${value}`]),
      '-p',
      `(version 1)(allow default)(deny file-write* ${rules.join(' ')})`,
      command,
      ...args,
    ],
  ];
}

export function spawnLocked(libraryPath: string): Spawner {
  return ({ command, args, cwd, env, signal }) => {
    const [program, programArgs] = lockedCommand(libraryPath, command, args);
    const child = spawn(program, programArgs, { cwd, env, signal, stdio: 'pipe' });
    child.stderr.on('data', (data: Buffer) => console.error('Claude Code:', data.toString()));
    return child;
  };
}

/** The size and time of every production file, to notice changes where they can't be prevented. */
export async function readProduction(libraryPath: string): Promise<Map<string, string>> {
  const folder = path.join(libraryPath, 'Production');
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  const files = await Promise.all(
    entries
      .filter((entry) => !entry.isDirectory())
      .map(async (entry) => {
        const file = path.join(entry.parentPath, entry.name);
        const info = await stat(file).catch(() => undefined);
        return [path.relative(libraryPath, file), `${info?.size}/${info?.mtimeMs}`] as const;
      }),
  );
  return new Map(files);
}

export function changedFiles(before: Map<string, string>, after: Map<string, string>): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter(
    (file) => before.get(file) !== after.get(file),
  );
}
