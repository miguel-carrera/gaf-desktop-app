import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { Workspace } from '../adapter/types';
import { CATALOG_FILE } from '../base/catalog';
import { isFolder } from '../base/files';

/** Checks that the two folders look like a GAF workspace. Returns the problems found. */
export async function checkWorkspace({
  brainPath,
  libraryPath,
}: Pick<Workspace, 'brainPath' | 'libraryPath'>): Promise<string[]> {
  const problems: string[] = [];

  if (!path.isAbsolute(brainPath) || !(await isFolder(brainPath))) {
    problems.push(`The core-knowledge folder doesn't exist: ${brainPath}`);
  } else {
    const hasCatalog = await stat(path.join(brainPath, CATALOG_FILE)).then(
      (info) => info.isFile(),
      () => false,
    );
    if (!hasCatalog) problems.push(`The core-knowledge folder has no ${CATALOG_FILE}.`);
    if (!(await isFolder(path.join(brainPath, 'scripts')))) {
      problems.push('The core-knowledge folder has no scripts folder.');
    }
  }

  if (!path.isAbsolute(libraryPath) || !(await isFolder(libraryPath))) {
    problems.push(`The automations library folder doesn't exist: ${libraryPath}`);
  } else {
    for (const name of ['Test', 'Production']) {
      if (!(await isFolder(path.join(libraryPath, name)))) {
        problems.push(`The automations library has no ${name} folder.`);
      }
    }
  }
  return problems;
}
