import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const SKIPPED_FOLDERS = new Set(['node_modules', '.git']);

function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** Reads a text file, or returns undefined if it doesn't exist. */
export async function readText(file: string): Promise<string | undefined> {
  try {
    return (await readFile(file, 'utf8')).replace(/^\uFEFF/, '');
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

export async function isFolder(folder: string): Promise<boolean> {
  return stat(folder).then(
    (info) => info.isDirectory(),
    () => false,
  );
}

export async function isFile(file: string): Promise<boolean> {
  return stat(file).then(
    (info) => info.isFile(),
    () => false,
  );
}

/** Lists a folder, or returns nothing if it doesn't exist. */
export async function listFolder(folder: string): Promise<Dirent[]> {
  try {
    return await readdir(folder, { withFileTypes: true });
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

/** Lists all files below `root` as sorted relative paths with forward slashes. */
export async function listFilesBelow(root: string, below = ''): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await listFolder(path.join(root, below))) {
    const relative = below ? `${below}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!SKIPPED_FOLDERS.has(entry.name)) files.push(...(await listFilesBelow(root, relative)));
    } else if (entry.name !== '.DS_Store') {
      files.push(relative);
    }
  }
  return files.sort();
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
