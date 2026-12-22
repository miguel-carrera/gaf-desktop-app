import { spawn } from 'node:child_process';
import path from 'node:path';

const TIMEOUT_MS = 5000;
const PATH_MARKER = '__GAF_PATH__';

export interface ProgramResult {
  succeeded: boolean;
  /** What the program printed. Empty if it couldn't start or took too long. */
  output: string;
}

/** Runs a program that is expected to print something and end quickly. Never throws. */
export function run(
  file: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs = TIMEOUT_MS,
): Promise<ProgramResult> {
  return new Promise((resolve) => {
    const child = spawn(file, args, {
      env,
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      // An interactive shell would otherwise take over the terminal that started the app.
      detached: process.platform !== 'win32',
    });
    let output = '';
    const finish = (result: ProgramResult = { succeeded: false, output: '' }) => {
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      child.stdout.destroy();
      finish();
    }, timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.on('error', () => finish());
    child.on('close', (code) => finish({ succeeded: code === 0, output }));
  });
}

/** Ends a process that was started as `detached`, and everything it started. */
export function killTree(pid: number, signal: 'SIGTERM' | 'SIGKILL'): void {
  if (process.platform === 'win32') {
    // Windows has no polite request for a program without a window, so this always forces it.
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    }).on('error', () => undefined);
    return;
  }
  try {
    // The process leads its own process group; a negative ID means the whole group.
    process.kill(-pid, signal);
  } catch {
    // Every process in the group has already ended.
  }
}

export function foldersIn(value: string | undefined, platform: NodeJS.Platform): string[] {
  const separator = platform === 'win32' ? ';' : ':';
  return (value ?? '').split(separator).filter((folder) => path.isAbsolute(folder));
}

/** Asks the login shell for its PATH: apps opened from Finder don't inherit it. */
export async function shellFolders(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): Promise<string[]> {
  if (platform === 'win32') return [];
  const shell = env['SHELL'] || (platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
  // Interactive as well as login, because nvm and similar tools are set up in .zshrc or .bashrc.
  // "env" prints PATH the same way in every shell, including fish.
  const script = `echo ${PATH_MARKER}; /usr/bin/env; echo ${PATH_MARKER}`;
  const { output } = await run(shell, ['-i', '-l', '-c', script], env);
  const variables = output.split(PATH_MARKER)[1];
  return foldersIn(/^PATH=(.*)$/m.exec(variables ?? '')?.[1], platform);
}
