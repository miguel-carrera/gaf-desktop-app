import { copyInto, findExisting, openDataFolder, readTaskData } from '@gaf/console-core';
import type { AppMode, DataPlaces, Environment, TaskData, Workspace } from '@gaf/console-core/ipc';
import { dialog, shell } from 'electron';
import { confirm } from './run-service';
import type { WorkspaceService } from './workspace-service';

/** Puts the files that a task reads into the framework's folders, and shows them. */
export class FileService {
  /** What the user chose in a file picker. Nothing else is ever copied. */
  readonly #chosen = new Set<string>();

  constructor(
    private readonly workspaces: WorkspaceService,
    private readonly mode: AppMode,
  ) {}

  async list(taskId: string): Promise<TaskData> {
    const { brainPath, libraryPath } = await this.#findWorkspace(taskId);
    return readTaskData(brainPath, libraryPath, taskId);
  }

  async listNew(taskId: string): Promise<DataPlaces> {
    const { brainPath, libraryPath } = this.workspaces.active;
    return (await readTaskData(brainPath, libraryPath, taskId)).test.input;
  }

  /** Opens a file picker. Returns nothing if the user cancels. */
  async choose(): Promise<string[]> {
    const { filePaths } = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
    });
    for (const file of filePaths) this.#chosen.add(file);
    return filePaths;
  }

  /** Lets the user choose input files for a task. Returns false if they cancel. */
  async add(taskId: string, environment: Environment, folder: string): Promise<boolean> {
    this.#check(environment);
    const workspace = await this.#findWorkspace(taskId);
    const files = await this.choose();
    return (
      files.length > 0 && (await this.copy(workspace, taskId, environment, folder, files)) !== null
    );
  }

  async openFolder(
    taskId: string,
    environment: Environment,
    kind: 'input' | 'output',
    relative: string,
  ): Promise<void> {
    this.#check(environment);
    if (kind !== 'input' && kind !== 'output') throw new Error('Unknown folder.');
    const { brainPath, libraryPath } = await this.#findWorkspace(taskId);
    const folder = await openDataFolder(
      brainPath,
      libraryPath,
      taskId,
      environment,
      kind,
      relative,
    );
    const problem = await shell.openPath(folder);
    if (problem) throw new Error(problem);
  }

  /** Copies chosen files, and returns their names, or null if the user doesn't replace a file. */
  async copy(
    { brainPath, libraryPath }: Workspace,
    taskId: string,
    environment: Environment,
    relative: string,
    files: string[],
  ): Promise<string[] | null> {
    if (!files.every((file) => this.#chosen.has(file))) throw new Error('Choose the files again.');
    const folder = await openDataFolder(
      brainPath,
      libraryPath,
      taskId,
      environment,
      'input',
      relative,
    );
    const existing = await findExisting(folder, files);
    if (existing.length > 0) {
      const canReplace = await confirm(
        existing.length === 1
          ? `Replace ${existing[0]} in ${relative}?`
          : `Replace ${existing.length} files in ${relative}?`,
        `The folder already has: ${existing.join(', ')}. The current content will be lost.`,
        'Replace',
      );
      if (!canReplace) return null;
    }
    return copyInto(folder, files, existing.length > 0);
  }

  #check(environment: Environment): void {
    if (environment !== 'test' && environment !== 'production') {
      throw new Error('Unknown environment.');
    }
    if (this.mode !== 'developer' && environment !== 'production') {
      throw new Error('Only production files can be used in read-only mode.');
    }
  }

  async #findWorkspace(taskId: string): Promise<Workspace> {
    const { active, adapter } = this.workspaces;
    const { tasks } = await adapter.listTasks();
    if (!tasks.some(({ id }) => id === taskId)) throw new Error(`Task not found: ${taskId}`);
    return active;
  }
}
