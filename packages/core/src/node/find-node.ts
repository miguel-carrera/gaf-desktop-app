import { spawn } from 'node:child_process';
import { access, constants, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NodeInfo, NodeSource } from '../ipc/index';

/** Oldest Node major version that the app accepts for running scripts and tasks. */
export const MINIMUM_NODE_MAJOR = 18;

const TIMEOUT_MS = 5000;
const PATH_MARKER = '__GAF_PATH__';

export interface FindNodeOptions {
  /** The path saved in settings, if the user chose one. */
  savedPath?: string | undefined;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
}

/** Returns what the program prints, or undefined if it fails or takes too long. */
function run(file: string, args: string[], env: NodeJS.ProcessEnv): Promise<string | undefined> {
  return new Promise((resolve) => {
    const child = spawn(file, args, {
      env,
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      // An interactive shell would otherwise take over the terminal that started the app.
      detached: process.platform !== 'win32',
    });
    let output = '';
    const finish = (result?: string) => {
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      child.stdout.destroy();
      finish();
    }, TIMEOUT_MS);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.on('error', () => finish());
    child.on('close', (code) => finish(code === 0 ? output : undefined));
  });
}

function foldersIn(value: string | undefined, platform: NodeJS.Platform): string[] {
  const separator = platform === 'win32' ? ';' : ':';
  return (value ?? '').split(separator).filter((folder) => path.isAbsolute(folder));
}

/** Asks the login shell for its PATH: apps opened from Finder don't inherit it. */
async function shellFolders(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): Promise<string[]> {
  if (platform === 'win32') return [];
  const shell = env['SHELL'] || (platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
  // Interactive as well as login, because nvm and similar tools are set up in .zshrc or .bashrc.
  // "env" prints PATH the same way in every shell, including fish.
  const script = `echo ${PATH_MARKER}; /usr/bin/env; echo ${PATH_MARKER}`;
  const output = await run(shell, ['-i', '-l', '-c', script], env);
  const variables = output?.split(PATH_MARKER)[1];
  return foldersIn(/^PATH=(.*)$/m.exec(variables ?? '')?.[1], platform);
}

async function versionFolders(root: string, below: string): Promise<string[]> {
  const names = await readdir(root).catch(() => []);
  return names
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .map((name) => path.join(root, name, below));
}

async function commonFolders(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  home: string,
): Promise<string[]> {
  if (platform === 'win32') {
    const programFiles = env['ProgramFiles'] ?? 'C:\\Program Files';
    const localData = env['LOCALAPPDATA'] ?? path.join(home, 'AppData', 'Local');
    return [
      path.join(programFiles, 'nodejs'),
      ...(env['NVM_SYMLINK'] ? [env['NVM_SYMLINK']] : []),
      path.join(localData, 'Programs', 'nodejs'),
      path.join(programFiles, 'Volta'),
    ];
  }
  const fnm =
    platform === 'darwin' ? ['Library', 'Application Support', 'fnm'] : ['.local', 'share', 'fnm'];
  return [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    path.join(home, '.volta', 'bin'),
    ...(await versionFolders(path.join(home, '.nvm', 'versions', 'node'), 'bin')),
    ...(await versionFolders(path.join(home, ...fnm, 'node-versions'), 'installation/bin')),
  ];
}

/**
 * Finds the user's Node: the saved path, then the app's PATH, then the login shell's PATH, then
 * common install folders. Returns the first supported version, or an older one if that is all
 * there is.
 */
export async function findNode({
  savedPath,
  env = process.env,
  platform = process.platform,
  home = os.homedir(),
}: FindNodeOptions = {}): Promise<NodeInfo> {
  const checked = new Set<string>();
  let tooOld: NodeInfo | undefined;

  async function check(file: string, source: NodeSource): Promise<NodeInfo | undefined> {
    if (checked.has(file)) return undefined;
    checked.add(file);
    try {
      await access(file, constants.X_OK);
    } catch {
      return undefined;
    }
    const version = /^v(\d+)\.\d+\.\d+/.exec((await run(file, ['--version'], env)) ?? '');
    if (!version) return undefined;
    const found: NodeInfo = {
      path: file,
      version: version[0].slice(1),
      source,
      supported: Number(version[1]) >= MINIMUM_NODE_MAJOR,
    };
    if (found.supported) return found;
    tooOld ??= found;
    return undefined;
  }

  let problem: string | undefined;
  if (savedPath) {
    const saved = await check(savedPath, 'saved');
    if (saved) return saved;
    problem = tooOld
      ? `The chosen Node is version ${tooOld.version}, but ${MINIMUM_NODE_MAJOR} or later is needed.`
      : `The chosen Node doesn't work: ${savedPath}`;
  }

  // Each search only runs if the ones before it found nothing.
  const searches: [NodeSource, () => string[] | Promise<string[]>][] = [
    ['path', () => foldersIn(env['PATH'] ?? env['Path'], platform)],
    ['shell', () => shellFolders(env, platform)],
    ['common', () => commonFolders(env, platform, home)],
  ];
  const command = platform === 'win32' ? 'node.exe' : 'node';
  for (const [source, folders] of searches) {
    for (const folder of await folders()) {
      const found = await check(path.join(folder, command), source);
      if (found) return { ...found, ...(problem && { problem }) };
    }
  }

  problem ??= tooOld
    ? `Node ${tooOld.version} is too old. Version ${MINIMUM_NODE_MAJOR} or later is needed.`
    : 'Node is not installed, or it could not be found.';
  return { ...(tooOld ?? { supported: false }), problem };
}
