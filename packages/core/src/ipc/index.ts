/**
 * The contract between the UI and the main process.
 * The UI and the sandboxed preload import this file, so it must not use Node or Electron.
 */

import type {
  ActionRecord,
  ChangeKind,
  Environment,
  NewWorkspace,
  Registry,
  RunFilter,
  RunOutput,
  RunRecord,
  SharedLibrary,
  DataPlaces,
  TaskData,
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

/** Where a program was found. */
export type ProgramSource = 'saved' | 'path' | 'shell' | 'common';

/** The Node that runs scripts and tasks. Without a path, none was found. */
export interface NodeInfo {
  path?: string;
  version?: string;
  source?: ProgramSource;
  supported: boolean;
  problem?: string;
}

/** A program that the user installed. Without a path, none was found. */
export interface ToolInfo {
  path?: string;
  version?: string;
  source?: ProgramSource;
}

/** Programs that a workspace may use, besides Node and Claude Code. */
export interface ToolsInfo {
  git: ToolInfo;
  python: ToolInfo;
  /** What the workspace uses for new tasks. Absent if it doesn't say. */
  runtime?: 'nodejs' | 'python';
}

/** Who pays for what Claude does. */
export type ClaudePayment =
  | { kind: 'plan'; plan?: string }
  | { kind: 'api-key'; source?: string }
  | { kind: 'provider'; provider: string }
  | { kind: 'unknown' };

/** The user's own Claude Code. Without a path, none was found. */
export interface ClaudeInfo {
  path?: string;
  version?: string;
  source?: ProgramSource;
  supported: boolean;
  /** How the user is signed in. Absent if they aren't. */
  payment?: ClaudePayment;
  problem?: string;
}

/** One part of the user's plan limits. */
export interface PlanLimit {
  period: 'five-hour' | 'seven-day';
  usedPercent: number;
  resetsAt?: string;
}

/**
 * - working: Claude is busy
 * - waiting: Claude needs an answer to a permission question
 * - idle: Claude finished, and the user can reply
 * - stopped: the user stopped Claude, or the app closed before it finished
 * - failed: Claude couldn't continue
 */
export type SessionStatus = 'working' | 'waiting' | 'idle' | 'stopped' | 'failed';

export type SessionEntry =
  | { kind: 'user' | 'claude' | 'error'; text: string }
  | { kind: 'tool'; id: string; name: string; summary: string; state: ToolState };

export type ToolState = 'running' | 'done' | 'failed' | 'denied';

/** Something that Claude may only do if the user allows it. */
export interface PermissionRequest {
  id: string;
  tool: string;
  /** What a framework script would do, in plain words. */
  summary?: string;
  /** The file it's about, if any. */
  file?: string;
  /** Everything that Claude wants to do, unshortened. */
  details: { label: string; text: string }[];
  /** Why Claude Code asks, if it says so. */
  reason?: string;
  isCommand: boolean;
  /** Whether the system keeps commands inside the workspace. If not, they can reach any file. */
  isConfined?: boolean;
}

/** The task that a session is about. */
export interface SessionTask {
  id: string;
  name: string;
}

export interface SessionSummary {
  id: string;
  /** Absent for a session about the whole workspace. */
  task?: SessionTask;
  title: string;
  status: SessionStatus;
  startedAt: string;
  updatedAt: string;
}

export interface SessionDetail extends SessionSummary {
  entries: SessionEntry[];
  /** What Claude is writing right now. */
  draft: string;
  requests: PermissionRequest[];
  tokens: number;
}

/** One point of the validation checklist, with what Claude found. */
export interface ValidationCheck {
  name: string;
  result: 'pass' | 'fail' | 'not-applicable';
  evidence: string;
}

/**
 * - none: there is no report
 * - outdated: the task's files changed after the report
 * - failed: at least one check failed
 * - passed: the user can mark the task as validated
 * - confirmed: the user did, so the task can be deployed
 */
export type ValidationStage = 'none' | 'outdated' | 'failed' | 'passed' | 'confirmed';

export interface ValidationState {
  stage: ValidationStage;
  checks: ValidationCheck[];
  checkedAt?: string;
  /** The newest Test run. It's outdated if the code changed after it started. */
  testRun: 'none' | 'outdated' | 'failed' | 'unfinished' | 'success';
}

/** What the user knows about a task that Claude should set up. */
export interface NewTask {
  id: string;
  name: string;
  /** Any text about the task, such as a message from its owner. */
  request: string;
  /** Files from `chooseFiles`, which are copied to the task's input folder in Test. */
  files?: string[];
  /** The input folder for the files, which the workspace defines. */
  filesFolder?: string;
}

/** A task definition that no longer says what the user approved. */
export interface DefinitionChange {
  before: string;
  after: string;
}

export interface SessionList {
  sessions: SessionSummary[];
  /** From the last session that reported them. Empty until then, or without a plan. */
  limits: PlanLimit[];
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
  'workspaces:create': { args: [workspace: NewWorkspace]; result: WorkspaceState };
  'workspaces:remove': { args: [id: string]; result: WorkspaceState };
  'workspaces:activate': { args: [id: string]; result: WorkspaceState };
  'tasks:list': { args: []; result: TaskList };
  'tasks:get': { args: [taskId: string]; result: TaskDetail };
  'runs:list': { args: [filter?: RunFilter]; result: RunRecord[] };
  'runs:start': {
    args: [taskId: string, environment: Environment, values?: Record<string, string>];
    result: string | null;
  };
  'runs:stop': { args: [runId: string]; result: boolean };
  'runs:output': { args: [runId: string]; result: RunOutput };
  // In read-only mode, the "files:" channels only work for production.
  'files:list': { args: [taskId: string]; result: TaskData };
  'files:choose': { args: []; result: string[] };
  'files:list-new': { args: [taskId: string]; result: DataPlaces };
  'files:add': {
    args: [taskId: string, environment: Environment, folder: string];
    result: boolean;
  };
  'files:open-folder': {
    args: [taskId: string, environment: Environment, kind: 'input' | 'output', folder: string];
    result: void;
  };
  'registry:get': { args: []; result: Registry };
  'libraries:list': { args: []; result: SharedLibrary[] };
  // The main process refuses every "actions:" channel unless the app is in developer mode.
  // An action returns null if the user cancels it.
  'actions:list': { args: []; result: ActionRecord[] };
  'actions:register': { args: [task: TaskRegistration]; result: ActionRecord | null };
  'actions:advance': { args: [taskId: string, status: string]; result: ActionRecord | null };
  'actions:cancel-update': { args: [taskId: string]; result: ActionRecord | null };
  'actions:publish': {
    args: [category: string, name: string, bump: VersionBump];
    result: ActionRecord | null;
  };
  // Developer mode only, like the actions.
  'claude:get': { args: []; result: ClaudeInfo };
  'claude:choose': { args: []; result: ClaudeInfo };
  'sessions:list': { args: []; result: SessionList };
  'sessions:get': { args: [id: string]; result: SessionDetail };
  'sessions:start': { args: [message: string, taskId?: string]; result: string };
  'sessions:create-task': { args: [task: NewTask]; result: string | null };
  'sessions:validation': { args: [taskId: string]; result: ValidationState };
  'sessions:definition': { args: [id: string]; result: DefinitionChange | null };
  'sessions:approve-definition': { args: [id: string, definition: string]; result: void };
  'sessions:send': { args: [id: string, message: string]; result: void };
  'sessions:answer': { args: [id: string, requestId: string, allow: boolean]; result: void };
  'sessions:stop': { args: [id: string]; result: void };
  'tools:get': { args: []; result: ToolsInfo };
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
  /** The session that changed. */
  'session:changed': string;
  /** The user chose a notification about this session. */
  'session:open': string;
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
  /** Creates a workspace in a new folder and makes it active. Developer mode only. */
  createWorkspace(workspace: NewWorkspace): Promise<WorkspaceState>;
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
  startRun(
    taskId: string,
    environment: Environment,
    /** What the user entered, by the name of the parameter. */
    values?: Record<string, string>,
  ): Promise<string | null>;
  /** Stops a run that the app started. Returns false if the user decides to let it continue. */
  stopRun(runId: string): Promise<boolean>;
  /** Returns what a run has printed so far. Only for runs that the app started. */
  getRunOutput(runId: string): Promise<RunOutput>;
  onRunOutput(callback: (runId: string) => void): () => void;
  onOpenRun(callback: (link: RunLink) => void): () => void;
  /** The files that a task reads and writes, in the framework's folders. */
  listFiles(taskId: string): Promise<TaskData>;
  /** Where the workspace keeps the input files of a task in Test that doesn't exist yet. */
  listNewTaskFiles(taskId: string): Promise<DataPlaces>;
  /** Opens a file picker. Returns an empty list if the user cancels. */
  chooseFiles(): Promise<string[]>;
  /** Lets the user choose files, and copies them to the task's input folder. */
  addFiles(taskId: string, environment: Environment, folder: string): Promise<boolean>;
  /** Shows a folder in Finder or Explorer, and creates it if needed. */
  openFilesFolder(
    taskId: string,
    environment: Environment,
    kind: 'input' | 'output',
    folder: string,
  ): Promise<void>;
  getRegistry(): Promise<Registry>;
  listLibraries(): Promise<SharedLibrary[]>;

  // Developer mode only. Each action asks the user to confirm the exact command, and returns
  // null if they cancel.
  /** Actions that the app ran in the active workspace, newest first. */
  listActions(): Promise<ActionRecord[]>;
  registerTask(task: TaskRegistration): Promise<ActionRecord | null>;
  /** Moves a task to `status`, which must be its `nextStep` or `otherStep`. */
  advanceTask(taskId: string, status: string): Promise<ActionRecord | null>;
  /** Gives up an update of a deployed task, if it has `cancelUpdate`. */
  cancelUpdate(taskId: string): Promise<ActionRecord | null>;
  publishLibrary(category: string, name: string, bump: VersionBump): Promise<ActionRecord | null>;

  /** Finds the user's Claude Code and how they are signed in. */
  getClaude(): Promise<ClaudeInfo>;
  /** Opens a file picker for the Claude Code program, and remembers the choice. */
  chooseClaude(): Promise<ClaudeInfo>;
  /** Claude sessions in the active workspace, newest first. */
  listSessions(): Promise<SessionList>;
  getSession(id: string): Promise<SessionDetail>;
  /** Starts a session about a task, or about the whole active workspace, and returns its ID. */
  startSession(message: string, taskId?: string): Promise<string>;
  /**
   * Starts a session in which Claude creates a new task, and returns its ID, or null if the user
   * doesn't want to replace an input file.
   */
  createTask(task: NewTask): Promise<string | null>;
  getValidation(taskId: string): Promise<ValidationState>;
  /** What changed in the session's task definition since the user approved it, if anything. */
  getDefinitionChange(id: string): Promise<DefinitionChange | null>;
  /** Approves exactly this text as the new definition, and lets Claude continue. */
  approveDefinition(id: string, definition: string): Promise<void>;
  /** Continues a session that isn't working. */
  sendToSession(id: string, message: string): Promise<void>;
  answerRequest(id: string, requestId: string, allow: boolean): Promise<void>;
  stopSession(id: string): Promise<void>;
  onSessionChanged(callback: (id: string) => void): () => void;
  onOpenSession(callback: (id: string) => void): () => void;

  /** Calls back after the active workspace's files change. Returns a function that stops this. */
  onWorkspaceChanged(callback: (kinds: ChangeKind[]) => void): () => void;

  /** Finds the other programs that the active workspace may use. Developer mode only. */
  getTools(): Promise<ToolsInfo>;
  getNode(): Promise<NodeInfo>;
  /** Opens a file picker for the Node program, and remembers the choice. */
  chooseNode(): Promise<NodeInfo>;
}
