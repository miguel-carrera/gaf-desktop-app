import { constants } from 'node:fs';
import { copyFile, mkdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { DataFile, DataFolder, DataPlaces, Environment, TaskData } from '../adapter/types';
import { resolveInside } from '../paths';
import { isFile, listFolder, readText } from './files';
import {
  isReserved,
  parseConfigFolders,
  parseManifestFolders,
  type FolderPatterns,
} from './local-files';

const MAX_FILES = 200;
const MAX_FOLDERS = 200;
const PLACEHOLDER = /\{([a-z][a-z0-9_]*)\}/g;

type Kind = 'input' | 'output';

/**
 * Where a task keeps its files, relative to the library. Only placeholders for values of a run,
 * such as {client_id}, are left. A side is missing if neither the task nor the workspace has it.
 */
export type DataPaths = Record<Environment, { [K in Kind]?: FolderPatterns }>;

/** "summarize-sales" becomes "SummarizeSales". */
const taskFolder = (taskId: string): string =>
  taskId
    .split(/[-_]+/)
    .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
    .join('');

/** Reads the folders from the task's manifest, or else from the workspace's configuration. */
export async function readDataPaths(
  brainPath: string,
  libraryPath: string,
  taskId: string,
): Promise<DataPaths> {
  const readManifest = async (folder: string) => {
    const file = `${folder}/${taskId}/manifest.yaml`;
    const place = resolveInside(path.join(libraryPath, folder), `${taskId}/manifest.yaml`);
    const content = place && (await readText(place));
    return typeof content === 'string' ? parseManifestFolders(content, file) : undefined;
  };
  const [config, inTest, inProduction] = await Promise.all([
    readText(path.join(brainPath, 'project-config.yaml')).then((text) =>
      parseConfigFolders(text ?? ''),
    ),
    readManifest('Test'),
    readManifest('Production'),
  ]);
  const pathsIn = (
    environment: Environment,
    manifest: Awaited<ReturnType<typeof readManifest>>,
  ) => {
    const find = (kind: Kind) => {
      const patterns = manifest?.[kind] ?? config[kind];
      if (!patterns) return {};
      if (patterns === 'none') return { [kind]: patterns };
      const known: Record<string, string> = {
        env: config.environments[environment],
        task_id: taskId,
        task_folder: taskFolder(taskId),
      };
      return {
        [kind]: patterns.map((pattern) =>
          pattern.replace(PLACEHOLDER, (whole, name: string) => known[name] ?? whole),
        ),
      };
    };
    return { ...find('input'), ...find('output') };
  };
  return {
    test: pathsIn('test', inTest ?? inProduction),
    production: pathsIn('production', inProduction ?? inTest),
  };
}

/** Resolves a folder for data. Throws if it's outside the library, or for code or logs. */
function inLibrary(libraryPath: string, folder: string): string {
  const resolved = resolveInside(libraryPath, folder);
  if (!resolved || resolved === path.resolve(libraryPath) || isReserved(folder)) {
    throw new Error(`This folder can’t be used for files: ${folder}`);
  }
  return resolved;
}

/** Matches one folder name, in which each placeholder stands for a value. */
function matcher(part: string): RegExp {
  const literal = part
    .split(/\{[a-z][a-z0-9_]*\}/)
    .map((text) => text.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&'));
  return new RegExp(`^${literal.join('[^./\\\\:*?"<>|\\p{Cc}{}][^/\\\\:*?"<>|\\p{Cc}{}]*')}$`, 'u');
}

/** Whether a folder is what a pattern describes, with a value for each placeholder. */
function matches(pattern: string, folder: string): boolean {
  const parts = pattern.split('/');
  const names = folder.split('/');
  return (
    parts.length === names.length &&
    parts.every((part, index) => {
      const name = names[index] ?? '';
      return matcher(part).test(name) && !/^\.+$|[. ]$/.test(name);
    })
  );
}

const subfoldersOf = async (libraryPath: string, folder: string): Promise<string[]> =>
  (await listFolder(path.join(libraryPath, folder)))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map(({ name }) => (folder ? `${folder}/${name}` : name));

/** The folders on disk that a pattern describes. */
async function expand(libraryPath: string, pattern: string): Promise<string[]> {
  let found = [''];
  for (const part of pattern.split('/')) {
    // Compares the names itself, because most disks don't tell "Input" from "input".
    const name = matcher(part);
    const below = await Promise.all(found.map((folder) => subfoldersOf(libraryPath, folder)));
    found = below.flat().filter((folder) => name.test(path.posix.basename(folder)));
  }
  return found;
}

async function readFolder(libraryPath: string, relative: string): Promise<DataFolder> {
  const folder = inLibrary(libraryPath, relative);
  const names = (await listFolder(folder))
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map(({ name }) => name)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const files = await Promise.all(
    names.slice(0, MAX_FILES).map(async (name): Promise<DataFile | undefined> => {
      const info = await stat(path.join(folder, name)).catch(() => undefined);
      return info && { name, size: info.size, changedAt: info.mtime.toISOString() };
    }),
  );
  return {
    path: relative,
    files: files.filter((file) => file !== undefined),
    hiddenFiles: Math.max(0, names.length - MAX_FILES),
  };
}

/** The folders of one side, with two levels of subfolders. */
async function readPlaces(
  libraryPath: string,
  patterns: FolderPatterns | undefined,
): Promise<DataPlaces> {
  if (!patterns) return { folders: [] };
  if (patterns === 'none') return { patterns, folders: [] };
  const found = await Promise.all(
    patterns.map(async (pattern) => {
      const roots = pattern.includes('{') ? await expand(libraryPath, pattern) : [pattern];
      const children = await Promise.all(roots.map((root) => subfoldersOf(libraryPath, root)));
      const deeper = await Promise.all(
        children.flat().map((folder) => subfoldersOf(libraryPath, folder)),
      );
      return [...roots, ...children.flat(), ...deeper.flat()];
    }),
  );
  const paths = [...new Set(found.flat())].sort((a, b) => a.localeCompare(b, 'en'));
  return {
    patterns,
    folders: await Promise.all(
      paths.slice(0, MAX_FOLDERS).map((folder) => readFolder(libraryPath, folder)),
    ),
  };
}

/** The input and output files of a task, in each environment. */
export async function readTaskData(
  brainPath: string,
  libraryPath: string,
  taskId: string,
): Promise<TaskData> {
  const paths = await readDataPaths(brainPath, libraryPath, taskId);
  const read = async (environment: Environment) => {
    const [input, output] = await Promise.all([
      readPlaces(libraryPath, paths[environment].input),
      readPlaces(libraryPath, paths[environment].output),
    ]);
    return { input, output };
  };
  const [test, production] = await Promise.all([read('test'), read('production')]);
  return { test, production };
}

/** The real place of a folder that may not exist yet. */
async function realPlace(folder: string): Promise<string> {
  try {
    return await realpath(folder);
  } catch {
    return path.join(await realPlace(path.dirname(folder)), path.basename(folder));
  }
}

/**
 * Creates `folder` if it doesn't exist, and returns its full path. It must be one that the task or
 * the workspace defines.
 */
export async function openDataFolder(
  brainPath: string,
  libraryPath: string,
  taskId: string,
  environment: Environment,
  kind: Kind,
  folder: string,
): Promise<string> {
  const patterns = (await readDataPaths(brainPath, libraryPath, taskId))[environment][kind];
  const { folders } = await readPlaces(libraryPath, patterns);
  const isDefined =
    folders.some((known) => known.path === folder) ||
    (Array.isArray(patterns) && patterns.some((pattern) => matches(pattern, folder)));
  if (!isDefined) {
    throw new Error('This isn’t a folder of the task. Its folders may have changed, so try again.');
  }
  const resolved = inLibrary(libraryPath, folder);
  // A link in the data folders must not lead to the code of a task.
  const real = path.relative(await realpath(libraryPath), await realPlace(resolved));
  if (path.isAbsolute(real) || real.startsWith('..') || isReserved(real)) {
    throw new Error(`This folder leads to a place that can’t be used for files: ${folder}`);
  }
  await mkdir(resolved, { recursive: true });
  return resolved;
}

/** The names of the files that `folder` already has. */
export async function findExisting(folder: string, sources: string[]): Promise<string[]> {
  const names = sources.map((source) => path.basename(source));
  const exists = await Promise.all(names.map((name) => isFile(path.join(folder, name))));
  return names.filter((_, index) => exists[index]);
}

/** Copies files into a folder. The originals stay where they are. */
export async function copyInto(
  folder: string,
  sources: string[],
  canReplace: boolean,
): Promise<string[]> {
  const names: string[] = [];
  for (const source of sources) {
    const name = path.basename(source);
    const target = path.join(folder, name);
    // Choosing a file that is already in the folder changes nothing.
    if (path.resolve(source) !== target) {
      await copyFile(source, target, canReplace ? 0 : constants.COPYFILE_EXCL);
    }
    names.push(name);
  }
  return names;
}
