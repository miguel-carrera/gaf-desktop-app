import path from 'node:path';
import { watch } from 'chokidar';
import type { ChangeKind } from '../adapter/types';
import type { LogFolder } from './runs';

/** Several files usually change together, so changes are reported once they settle. */
const SETTLE_MS = 200;

function isBelow(folder: string, file: string): boolean {
  const relative = path.relative(folder, file);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** Decides which data a changed file belongs to. */
export function classifyChange(
  file: string,
  logFolders: string[],
  registryFolders: string[],
): ChangeKind[] {
  // Task summaries include run counts and the last run.
  if (logFolders.some((folder) => isBelow(folder, file))) return ['runs', 'tasks'];
  if (registryFolders.some((folder) => isBelow(folder, file))) return ['registry'];
  return ['tasks'];
}

export function watchWorkspace(
  brainPath: string,
  libraryPath: string,
  findLogs: () => Promise<LogFolder[]>,
  onChange: (kinds: ChangeKind[]) => void,
): () => Promise<void> {
  const taskRegistry = path.join(brainPath, 'task-registry');
  const registryFolders = ['storage-registry', 'schemas'].map((name) => path.join(brainPath, name));
  const workFolder = path.join(libraryPath, 'work');
  let logFolders = [path.join(libraryPath, 'logs')];

  const pending = new Set<ChangeKind>();
  let timer: NodeJS.Timeout | undefined;
  let closed = false;

  const watcher = watch([taskRegistry, ...registryFolders, libraryPath], {
    ignoreInitial: true,
    ignored: (file) => {
      const name = path.basename(file);
      return name === 'node_modules' || name === '.git' || file === workFolder;
    },
  });

  watcher.on('all', (_event, file) => {
    for (const kind of classifyChange(file, logFolders, registryFolders)) pending.add(kind);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const kinds = [...pending];
      pending.clear();
      onChange(kinds);
    }, SETTLE_MS);
  });
  watcher.on('error', (error) => console.error('Watching the workspace failed:', error));

  // The log-writer can be configured to write logs outside the library.
  void findLogs().then((found) => {
    if (closed) return;
    const folders = found.map(({ folder }) => folder);
    logFolders = [...logFolders, ...folders];
    watcher.add(folders.filter((folder) => !isBelow(libraryPath, folder)));
  });

  return async () => {
    closed = true;
    clearTimeout(timer);
    await watcher.close();
  };
}
