import { access, constants, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NodeInfo, ProgramSource } from '../ipc/index';
import { foldersIn, run, shellFolders } from './programs';

/** Oldest Node major version that the app accepts for running scripts and tasks. */
export const MINIMUM_NODE_MAJOR = 18;

export interface FindNodeOptions {
  /** The path saved in settings, if the user chose one. */
  savedPath?: string | undefined;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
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

  async function check(file: string, source: ProgramSource): Promise<NodeInfo | undefined> {
    if (checked.has(file)) return undefined;
    checked.add(file);
    try {
      await access(file, constants.X_OK);
    } catch {
      return undefined;
    }
    const { output } = await run(file, ['--version'], env);
    const version = /^v(\d+)\.\d+\.\d+/.exec(output);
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
  const searches: [ProgramSource, () => string[] | Promise<string[]>][] = [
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
