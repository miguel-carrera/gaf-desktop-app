import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { Workspace } from '../adapter/types';
import { checkWorkspace } from './check';

const settingsSchema = z.object({
  workspaces: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string(),
        brainPath: z.string(),
        libraryPath: z.string(),
      }),
    )
    .default([]),
  activeWorkspaceId: z.string().optional(),
  nodePath: z.string().optional(),
  claudePath: z.string().optional(),
});

export type Settings = z.infer<typeof settingsSchema>;

/**
 * Remembers what the user chose in the app: workspaces, and the paths of Node and Claude Code. This is separate from
 * config.json, which holds the mode and is only ever edited by hand.
 */
export class SettingsStore {
  #settings: Settings = { workspaces: [] };
  #lastSave: Promise<void> = Promise.resolve();

  private constructor(private readonly file: string) {}

  static async open(file: string): Promise<SettingsStore> {
    const store = new SettingsStore(file);
    let content: string;
    try {
      content = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return store;
      throw error;
    }
    try {
      store.#settings = settingsSchema.parse(JSON.parse(content));
    } catch {
      // Start with empty settings, but keep the unreadable file so nothing is lost.
      await rename(file, `${file}.invalid`);
    }
    return store;
  }

  get settings(): Readonly<Settings> {
    return this.#settings;
  }

  get activeWorkspace(): Workspace | undefined {
    const { workspaces, activeWorkspaceId } = this.#settings;
    return workspaces.find(({ id }) => id === activeWorkspaceId);
  }

  /** Adds a workspace and makes it the active one. Throws if the folders aren't valid. */
  async addWorkspace(input: Omit<Workspace, 'id'>): Promise<Workspace> {
    const problems = await checkWorkspace(input);
    if (problems.length > 0) throw new Error(problems.join('\n'));

    const brainPath = path.resolve(input.brainPath);
    const libraryPath = path.resolve(input.libraryPath);
    const isSame = (other: Workspace) =>
      other.brainPath === brainPath && other.libraryPath === libraryPath;
    if (this.#settings.workspaces.some(isSame)) {
      throw new Error('This workspace has already been added.');
    }

    const name = input.name.trim() || path.basename(path.dirname(brainPath));
    const workspace = { id: randomUUID(), name, brainPath, libraryPath };
    await this.#save({
      ...this.#settings,
      workspaces: [...this.#settings.workspaces, workspace],
      activeWorkspaceId: workspace.id,
    });
    return workspace;
  }

  /** Forgets a workspace. Its files are not touched. */
  async removeWorkspace(id: string): Promise<void> {
    const { activeWorkspaceId, ...rest } = this.#settings;
    const workspaces = rest.workspaces.filter((workspace) => workspace.id !== id);
    const nextActive = activeWorkspaceId === id ? workspaces[0]?.id : activeWorkspaceId;
    await this.#save({
      ...rest,
      workspaces,
      ...(nextActive && { activeWorkspaceId: nextActive }),
    });
  }

  async activateWorkspace(id: string): Promise<void> {
    if (!this.#settings.workspaces.some((workspace) => workspace.id === id)) {
      throw new Error('Workspace not found.');
    }
    await this.#save({ ...this.#settings, activeWorkspaceId: id });
  }

  async setNodePath(nodePath: string): Promise<void> {
    await this.#save({ ...this.#settings, nodePath });
  }

  async setClaudePath(claudePath: string): Promise<void> {
    await this.#save({ ...this.#settings, claudePath });
  }

  /** Saves one change at a time, replacing the file in one step so it is never half-written. */
  #save(settings: Settings): Promise<void> {
    this.#settings = settings;
    const content = `${JSON.stringify(settings, null, 2)}\n`;
    const save = async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      await writeFile(`${this.file}.tmp`, content);
      await rename(`${this.file}.tmp`, this.file);
    };
    const saving = this.#lastSave.then(save);
    this.#lastSave = saving.catch(() => undefined);
    return saving;
  }
}
