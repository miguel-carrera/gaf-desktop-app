/**
 * The contract between the UI and the main process.
 * The UI and the sandboxed preload import this file, so it must not use Node or Electron.
 */

import type {
  ActionRecord,
  ChangeKind,
  Environment,
  Registry,
  RunFilter,
  RunOutput,
  RunRecord,
  SharedLibrary,
  TaskDetail,
  TaskList,
  TaskRegistration,
  VersionBump,
  Workspace,
} from '../adapter/types';

export type * from '../adapter/types';

export interface AppInfo {
  appVersion: string;
  electronVersion: string;
  nodeVersion: string;
  platform: string;
}

/**
 * What the user can do:
 * - readonly: view production tasks and run them
 * - developer: view everything, and create, change, and deploy tasks
 */
export type AppMode = 'readonly' | 'developer';

export interface AppConfigState {
  mode: AppMode;
  /** Full path of the config file. */
  file: string;
  /** Why the config file couldn't be used. If set, `mode` is the read-only default. */
  problem?: string;
}

export interface WorkspaceState {
  workspaces: Workspace[];
  activeWorkspaceId?: string;
}

export type NodeSource = 'saved' | 'path' | 'shell' | 'common';

/** The Node that runs scripts and tasks. Without a path, none was found. */
export interface NodeInfo {
  path?: string;
  version?: string;
  source?: NodeSource;
  supported: boolean;
  problem?: string;
}

/** A run to show on its task's page. */
export interface RunLink {
  taskId: string;
  runId: string;
}

/** Every IPC channel, with its arguments and result. */
export interface IpcContract {
  'app:get-info': { args: []; result: AppInfo };
  'app:get-config': { args: []; result: AppConfigState };
  'workspaces:get': { args: []; result: WorkspaceState };
  'workspaces:choose-folder': { args: []; result: string | null };
  'workspaces:add': { args: [workspace: Omit<Workspace, 'id'>]; result: WorkspaceState };
  'workspaces:remove': { args: [id: string]; result: WorkspaceState };
  'workspaces:activate': { args: [id: string]; result: WorkspaceState };
  'tasks:list': { args: []; result: TaskList };
  'tasks:get': { args: [taskId: string]; result: TaskDetail };
  'runs:list': { args: [filter?: RunFilter]; result: RunRecord[] };
  'runs:start': { args: [taskId: string, environment: Environment]; result: string | null };
  'runs:stop': { args: [runId: string]; result: boolean };
  'runs:output': { args: [runId: string]; result: RunOutput };
  'registry:get': { args: []; result: Registry };
  'libraries:list': { args: []; result: SharedLibrary[] };
  // The main process refuses every "actions:" channel unless the app is in developer mode.
  // An action returns null if the user cancels it.
  'actions:list': { args: []; result: ActionRecord[] };
  'actions:register': { args: [task: TaskRegistration]; result: ActionRecord | null };
  'actions:advance': { args: [taskId: string, status: string]; result: ActionRecord | null };
  'actions:publish': {
    args: [category: string, name: string, bump: VersionBump];
    result: ActionRecord | null;
  };
  'node:get': { args: []; result: NodeInfo };
  'node:choose': { args: []; result: NodeInfo };
}

export type IpcChannel = keyof IpcContract;
export type IpcArgs<C extends IpcChannel> = IpcContract[C]['args'];
export type IpcResult<C extends IpcChannel> = IpcContract[C]['result'];

/** Messages that the main process sends to the UI. */
export interface IpcEvents {
  'workspace:changed': ChangeKind[];
  /** The run that printed something. */
  'run:output': string;
  /** The user chose a notification about this run. */
  'run:open': RunLink;
}

/** The API that the preload exposes to the UI as `window.gaf`. */
export interface GafApi {
  getAppInfo(): Promise<AppInfo>;
  getConfig(): Promise<AppConfigState>;

  getWorkspaces(): Promise<WorkspaceState>;
  /** Opens a folder picker. Returns null if the user cancels. */
  chooseFolder(): Promise<string | null>;
  /** Adds a workspace and makes it active. Fails if the folders aren't valid. */
  addWorkspace(workspace: Omit<Workspace, 'id'>): Promise<WorkspaceState>;
  /** Forgets a workspace without touching its files. */
  removeWorkspace(id: string): Promise<WorkspaceState>;
  activateWorkspace(id: string): Promise<WorkspaceState>;

  // These read the active workspace, and fail if there is none.
  listTasks(): Promise<TaskList>;
  getTask(taskId: string): Promise<TaskDetail>;
  listRuns(filter?: RunFilter): Promise<RunRecord[]>;
  /**
   * Starts a task and returns the run's ID. If the task may already be running elsewhere, asks
   * the user first, and returns null if they cancel.
   */
  startRun(taskId: string, environment: Environment): Promise<string | null>;
  /** Stops a run that the app started. Returns false if the user decides to let it continue. */
  stopRun(runId: string): Promise<boolean>;
  /** Returns what a run has printed so far. Only for runs that the app started. */
  getRunOutput(runId: string): Promise<RunOutput>;
  onRunOutput(callback: (runId: string) => void): () => void;
  onOpenRun(callback: (link: RunLink) => void): () => void;
  getRegistry(): Promise<Registry>;
  listLibraries(): Promise<SharedLibrary[]>;

  // Developer mode only. Each action asks the user to confirm the exact command, and returns
  // null if they cancel.
  /** Actions that the app ran in the active workspace, newest first. */
  listActions(): Promise<ActionRecord[]>;
  registerTask(task: TaskRegistration): Promise<ActionRecord | null>;
  /** Moves a task to its next status. `status` must be the one in the task's `nextStep`. */
  advanceTask(taskId: string, status: string): Promise<ActionRecord | null>;
  publishLibrary(category: string, name: string, bump: VersionBump): Promise<ActionRecord | null>;

  /** Calls back after the active workspace's files change. Returns a function that stops this. */
  onWorkspaceChanged(callback: (kinds: ChangeKind[]) => void): () => void;

  getNode(): Promise<NodeInfo>;
  /** Opens a file picker for the Node program, and remembers the choice. */
  chooseNode(): Promise<NodeInfo>;
}
