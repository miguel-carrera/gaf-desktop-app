import { BaseAdapter, type RunManager, type SettingsStore } from '@gaf/console-core';
import type {
  AppMode,
  ChangeKind,
  TierAdapter,
  Workspace,
  WorkspaceState,
} from '@gaf/console-core/ipc';

/** Keeps one adapter open, for the active workspace, and watches its files. */
export class WorkspaceService {
  #open: { id: string; adapter: TierAdapter; stopWatching: () => Promise<void> } | undefined;

  constructor(
    readonly settings: SettingsStore,
    private readonly runs: RunManager,
    private readonly mode: AppMode,
    private readonly onChange: (kinds: ChangeKind[]) => void,
  ) {
    this.#openActive();
  }

  get state(): WorkspaceState {
    const { workspaces, activeWorkspaceId } = this.settings.settings;
    return { workspaces, ...(activeWorkspaceId && { activeWorkspaceId }) };
  }

  get adapter(): TierAdapter {
    if (!this.#open) throw new Error('No workspace is open.');
    return this.#open.adapter;
  }

  get active(): Workspace {
    const { activeWorkspace } = this.settings;
    if (!activeWorkspace) throw new Error('No workspace is open.');
    return activeWorkspace;
  }

  async add(workspace: Omit<Workspace, 'id'>): Promise<WorkspaceState> {
    await this.settings.addWorkspace(workspace);
    return this.#openActive();
  }

  async remove(id: string): Promise<WorkspaceState> {
    await this.settings.removeWorkspace(id);
    return this.#openActive();
  }

  async activate(id: string): Promise<WorkspaceState> {
    await this.settings.activateWorkspace(id);
    return this.#openActive();
  }

  #openActive(): WorkspaceState {
    const active = this.settings.activeWorkspace;
    if (this.#open?.id !== active?.id) {
      void this.#open?.stopWatching();
      this.#open = undefined;
      if (active) {
        const adapter = new BaseAdapter(
          active,
          Date.now,
          () => this.runs.list(active.libraryPath),
          this.mode === 'readonly',
        );
        this.#open = { id: active.id, adapter, stopWatching: adapter.watch(this.onChange) };
      }
    }
    return this.state;
  }
}
