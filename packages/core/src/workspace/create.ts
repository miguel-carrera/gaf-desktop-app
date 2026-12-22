import { existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import type { NewWorkspace, Workspace } from '../adapter/types';
import { isFile, isFolder } from '../base/files';
import { run } from '../node/programs';
import { childEnvironment } from '../runs/run-manager';
import { checkWorkspace } from './check';

/** The framework's public repositories. A new workspace starts as a copy of their latest version. */
const TEMPLATES = 'https://codeload.github.com/miguel-carrera';
const DOWNLOAD_MS = 60_000;
const UNPACK_MS = 30_000;
const INSTALL_MS = 120_000;

export interface CreateOptions {
  /** The user's Node, which prepares the framework's scripts. */
  nodePath: string;
  env?: NodeJS.ProcessEnv;
  fetch?: (url: string, options: { signal: AbortSignal }) => Promise<Response>;
}

/** The name of a workspace as a folder: "Café & Co" becomes "cafe-co". */
export function folderName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 50)
    .replace(/^-|-$/g, '');
}

/** The system's own program, which can also unpack archives on Windows. */
function tarProgram(env: NodeJS.ProcessEnv): string {
  if (process.platform !== 'win32') return '/usr/bin/tar';
  return path.join(env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe');
}

async function download(
  repository: string,
  folder: string,
  { fetch = globalThis.fetch, env = process.env }: CreateOptions,
): Promise<void> {
  const archive = `${folder}.tar.gz`;
  try {
    const signal = AbortSignal.timeout(DOWNLOAD_MS);
    const response = await fetch(`${TEMPLATES}/${repository}/tar.gz/refs/heads/main`, { signal });
    if (!response.ok) throw new Error(`GitHub answered with ${response.status}`);
    await writeFile(archive, Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `The framework couldn’t be downloaded from GitHub. Check your internet connection and try again.\n${repository}: ${reason}`,
      { cause: error },
    );
  }
  await mkdir(folder);
  // GitHub puts everything in one folder, which isn't needed here.
  const args = ['-xzf', archive, '-C', folder, '--strip-components=1'];
  const { succeeded } = await run(tarProgram(env), args, env, UNPACK_MS);
  await rm(archive);
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  // A link could lead out of the workspace. The framework has none.
  const isPlain = entries.every((entry) => entry.isFile() || entry.isDirectory());
  if (!succeeded || !isPlain) throw new Error(`The download of ${repository} is damaged.`);
}

/** npm's own code, so that it can be started with Node on every system. */
async function findNpm(nodePath: string): Promise<string | undefined> {
  const below = path.join('node_modules', 'npm', 'bin', 'npm-cli.js');
  const real = await realpath(nodePath).catch(() => nodePath);
  const besideNode = [nodePath, real].map((file) => path.dirname(file));
  const linked = await Promise.all(
    besideNode.map((folder) => realpath(path.join(folder, 'npm')).catch(() => '')),
  );
  const candidates = [
    ...linked.filter((file) => file.endsWith('.js')),
    ...besideNode.flatMap((folder) => [
      path.join(folder, below),
      path.join(folder, '..', 'lib', below),
    ]),
  ];
  return candidates.find(existsSync);
}

/**
 * Installs what the framework's scripts need. If this fails, the workspace still works for
 * everything else, and the app shows the command when a script is needed.
 */
async function installPackages(scripts: string, options: CreateOptions): Promise<void> {
  const { nodePath, env = process.env } = options;
  const npm = await findNpm(nodePath);
  if (!npm) return;
  const flags = ['--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock'];
  const args = [npm, 'install', '--prefix', scripts, ...flags];
  await run(nodePath, args, childEnvironment(env, nodePath), INSTALL_MS);
}

async function prepareBrain(brain: string, libraryName: string): Promise<void> {
  const file = path.join(brain, 'project-config.yaml');
  const config = await readFile(file, 'utf8');
  const key = /^automations_library_dir:.*$/m;
  if (!key.test(config)) throw new Error('The framework’s project-config.yaml has changed.');
  await writeFile(file, config.replace(key, `automations_library_dir: ${libraryName}`));
}

async function prepareLibrary(library: string, libraryName: string): Promise<void> {
  for (const name of ['Test', 'Production']) {
    await mkdir(path.join(library, 'logs', name), { recursive: true });
  }
  // Tasks and shared libraries are ES modules.
  const packageFile = path.join(library, 'package.json');
  if (!(await isFile(packageFile))) {
    const content = { name: libraryName, version: '1.0.0', private: true, type: 'module' };
    await writeFile(packageFile, `${JSON.stringify(content, null, 2)}\n`);
  }
  // Every task needs the log writer, and its settings hold no keys. The user fills in the others.
  const clients = path.join(library, 'shared', 'clients');
  for (const name of await readdir(clients).catch(() => [])) {
    const config = path.join(clients, name, 'config.json');
    const example = path.join(clients, name, 'config.example.json');
    if (/^log-writer(_v|$)/.test(name) && !(await isFile(config)) && (await isFile(example))) {
      await copyFile(example, config);
    }
  }
}

/**
 * Creates a workspace in a new folder, from the framework's repositories. The folder only gets its
 * name when everything is in place, so a failure leaves nothing behind.
 */
export async function createWorkspace(
  { name, parentPath }: NewWorkspace,
  options: CreateOptions,
): Promise<Omit<Workspace, 'id'>> {
  const slug = folderName(name);
  if (!slug) throw new Error('Enter a name with letters or numbers.');
  if (!path.isAbsolute(parentPath) || !(await isFolder(parentPath))) {
    throw new Error(`This folder doesn’t exist: ${parentPath}`);
  }
  const target = path.join(parentPath, slug);
  const checkFree = () => {
    if (existsSync(target)) {
      throw new Error(`This folder already exists: ${target}\nChoose another name or place.`);
    }
  };
  checkFree();

  const brainName = `${slug}-core-knowledge`;
  const libraryName = `${slug}-automations-library`;
  const draft = await mkdtemp(path.join(parentPath, `.${slug}-`));
  try {
    const brain = path.join(draft, brainName);
    const library = path.join(draft, libraryName);
    // One that fails must not leave the other still writing.
    const downloads = await Promise.allSettled([
      download('gaf-core-knowledge', brain, options),
      download('gaf-automations-library', library, options),
    ]);
    for (const result of downloads) if (result.status === 'rejected') throw result.reason;

    await prepareBrain(brain, libraryName);
    await prepareLibrary(library, libraryName);
    const problems = await checkWorkspace({ brainPath: brain, libraryPath: library });
    if (problems.length > 0) throw new Error(problems.join('\n'));
    await installPackages(path.join(brain, 'scripts'), options);
    checkFree();
    await rename(draft, target);
  } catch (error) {
    await rm(draft, { recursive: true, force: true, maxRetries: 5 });
    throw error;
  }
  return {
    name: name.trim(),
    brainPath: path.join(target, brainName),
    libraryPath: path.join(target, libraryName),
  };
}
