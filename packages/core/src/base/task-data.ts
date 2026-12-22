import { constants } from 'node:fs';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import type { DataFile, DataFolder, Environment, TaskData } from '../adapter/types';
import { resolveInside } from '../paths';
import { isFile, listFolder, readText } from './files';

/** The framework's own pattern, for a workspace whose configuration doesn't have one. */
const DEFAULTS = {
  inputs_path: 'work/{env}/input/{task_folder}',
  outputs_path: 'work/{env}/output/{task_folder}',
  env_values: { test: 'Test', production: 'Production' },
};

const configSchema = z.object({
  local_filesystem: z.object({
    inputs_path: z.string().min(1).default(DEFAULTS.inputs_path),
    outputs_path: z.string().min(1).default(DEFAULTS.outputs_path),
    env_values: z
      .object({
        test: z.string().default(DEFAULTS.env_values.test),
        production: z.string().default(DEFAULTS.env_values.production),
      })
      .default(DEFAULTS.env_values),
  }),
});

/** Folders inside the library, with forward slashes. */
export type DataPaths = Record<Environment, { input: string; output: string }>;

/** "summarize-sales" becomes "SummarizeSales". */
const taskFolder = (taskId: string): string =>
  taskId
    .split(/[-_]+/)
    .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
    .join('');

/** Where the framework keeps the input and output files of a task. */
export async function readDataPaths(brainPath: string, taskId: string): Promise<DataPaths> {
  let config = DEFAULTS;
  try {
    const content = await readText(path.join(brainPath, 'project-config.yaml'));
    config = configSchema.parse(parse(content ?? '')).local_filesystem;
  } catch {
    // The framework's own pattern still applies.
  }
  const fill = (pattern: string, environment: Environment) =>
    path.posix.normalize(
      pattern
        .replaceAll('{env}', config.env_values[environment])
        .replaceAll('{task_folder}', taskFolder(taskId)),
    );
  const pathsIn = (environment: Environment) => ({
    input: fill(config.inputs_path, environment),
    output: fill(config.outputs_path, environment),
  });
  return { test: pathsIn('test'), production: pathsIn('production') };
}

function inLibrary(libraryPath: string, folder: string): string {
  const resolved = resolveInside(libraryPath, folder);
  if (!resolved || resolved === path.resolve(libraryPath)) {
    throw new Error(`The folder for files in project-config.yaml can’t be used: ${folder}`);
  }
  return resolved;
}

async function readFolder(libraryPath: string, relative: string): Promise<DataFolder> {
  const folder = inLibrary(libraryPath, relative);
  const entries = await listFolder(folder);
  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map(async ({ name }): Promise<DataFile | undefined> => {
        const info = await stat(path.join(folder, name)).catch(() => undefined);
        return info && { name, size: info.size, changedAt: info.mtime.toISOString() };
      }),
  );
  return {
    path: relative,
    files: files
      .filter((file) => file !== undefined)
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
  };
}

/** The input and output files of a task, in each environment. */
export async function readTaskData(
  brainPath: string,
  libraryPath: string,
  taskId: string,
): Promise<TaskData> {
  const paths = await readDataPaths(brainPath, taskId);
  const read = async (environment: Environment) => {
    const [input, output] = await Promise.all([
      readFolder(libraryPath, paths[environment].input),
      readFolder(libraryPath, paths[environment].output),
    ]);
    return { input, output };
  };
  const [test, production] = await Promise.all([read('test'), read('production')]);
  return { test, production };
}

/** Creates the folder for a task's files if it doesn't exist, and returns its full path. */
export async function openDataFolder(
  brainPath: string,
  libraryPath: string,
  taskId: string,
  environment: Environment,
  kind: 'input' | 'output',
): Promise<string> {
  const paths = await readDataPaths(brainPath, taskId);
  const folder = inLibrary(libraryPath, paths[environment][kind]);
  await mkdir(folder, { recursive: true });
  return folder;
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
