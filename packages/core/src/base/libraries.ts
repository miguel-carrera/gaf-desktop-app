import path from 'node:path';
import type { SharedLibrary, TaskManifest } from '../adapter/types';
import { resolveInside } from '../paths';
import { isFolder, listFolder } from './files';

const PUBLISHED = /^(.+)_v(\d+\.\d+\.\d+)$/;

/** Published libraries have a version at the end of their folder name. */
export const isPublished = (folder: string): boolean => PUBLISHED.test(path.posix.basename(folder));

export async function listLibraries(libraryPath: string): Promise<SharedLibrary[]> {
  const shared = path.join(libraryPath, 'shared');
  const folders = async (folder: string) =>
    (await listFolder(folder))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(({ name }) => name)
      .filter((name) => name !== 'node_modules');

  const libraries: SharedLibrary[] = [];
  for (const category of await folders(shared)) {
    const byName = new Map<string, SharedLibrary>();
    for (const folder of await folders(path.join(shared, category))) {
      const published = PUBLISHED.exec(folder);
      const name = published?.[1] ?? folder;
      const library = byName.get(name) ?? {
        category,
        name,
        hasDevelopmentFolder: false,
        versions: [],
      };
      if (published?.[2]) library.versions.push(published[2]);
      else library.hasDevelopmentFolder = true;
      byName.set(name, library);
    }
    libraries.push(...byName.values());
  }
  for (const { versions } of libraries) {
    versions.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  }
  return libraries.sort((a, b) =>
    `${a.category}/${a.name}`.localeCompare(`${b.category}/${b.name}`),
  );
}

/** Libraries that stop a deploy, by the same rule as deploy-task.js. */
export async function findUnpublished(
  libraryPath: string,
  manifest: TaskManifest | undefined,
): Promise<string[]> {
  const found: string[] = [];
  for (const { folder } of manifest?.sharedDependencies ?? []) {
    const target = resolveInside(path.join(libraryPath, 'shared'), folder);
    if (target && !isPublished(folder) && (await isFolder(target))) found.push(folder);
  }
  return found;
}
