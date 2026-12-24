/**
 * Data shared by every tier and by the UI. Types only: the sandboxed UI imports this file.
 */

export type Environment = 'test' | 'production';

export interface DataFile {
  name: string;
  /** In bytes. */
  size: number;
  changedAt: string;
}

/** A folder for the files that a task reads or writes. It may not exist yet. */
export interface DataFolder {
  /** Relative to the automations library. */
  path: string;
  files: DataFile[];
  /** How many more files the folder has. */
  hiddenFiles: number;
}

export interface DataPlaces {
  /**
   * Folders relative to the library, in which {client_id} and the like stand for a value. "none"
   * means that there are no such files on this computer. Missing if nobody defined it.
   */
  patterns?: string[] | 'none';
  /** The folders that the patterns describe, with their subfolders. */
  folders: DataFolder[];
}

export type TaskData = Record<Environment, { input: DataPlaces; output: DataPlaces }>;

/** What the user enters to create a workspace. */
export interface NewWorkspace {
  name: string;
  /** The folder in which the workspace gets its own new folder. */
  parentPath: string;
}

export interface Workspace {
  id: string;
  name: string;
  /** The core-knowledge folder: catalog, registries, and scripts. */
  brainPath: string;
  /** The automations library folder: Test/, Production/, shared/, and logs/. */
  libraryPath: string;
}

export type IssueCode =
  | 'invalid-catalog-entry'
  | 'invalid-file'
  | 'invalid-log'
  | 'missing-file'
  | 'missing-folder'
  | 'missing-library'
  | 'not-in-catalog'
  | 'production-mismatch'
  | 'status-mismatch'
  | 'unknown-status'
  | 'unpublished-library';

export interface Issue {
  code: IssueCode;
  message: string;
  /** The file or folder to look at, relative to the Brain or the library. */
  file?: string;
}

/**
 * How a run is shown. The framework only knows running, success, and failed. A log that says
 * "running" doesn't prove the run is alive, so it is shown as unconfirmed, and later as
 * possibly interrupted. For runs that the app started, it knows more: "running" means that the
 * process is alive, and "interrupted" that it ended without a final status.
 */
export type RunStatus =
  'running' | 'success' | 'failed' | 'interrupted' | 'unconfirmed' | 'possibly-interrupted';

export interface RunRecord {
  /** Unique within a workspace. */
  id: string;
  taskId: string;
  taskName: string;
  agentId: string;
  environment: Environment;
  status: RunStatus;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  errorMessage?: string;
  /** Full path of the log file. Absent if the task didn't write one. */
  file?: string;
  /** Set if the app started this run, so its output is available. */
  consoleRunId?: string;
  stoppedByUser?: boolean;
  /** What the user entered. Only known for runs that the app started. */
  parameters?: RunParameter[];
}

/** What a run printed. If it was long, only the end is kept. */
export interface RunOutput {
  text: string;
  truncated: boolean;
}

export interface RunFilter {
  taskId?: string;
  environment?: Environment;
  /** Return only the newest runs. */
  limit?: number;
}

export interface SharedDependency {
  name: string;
  /** Relative to shared/. */
  folder: string;
}

export interface TaskSummary {
  id: string;
  name: string;
  version: string;
  /** Normally a lifecycle status such as DRAFT; an unknown value is kept and reported. */
  status: string;
  environment: Environment;
  complexityTier: string;
  owner: string;
  trigger: string;
  businessGoal: string;
  successMetric: string;
  registeredAt?: string;
  /** Task folder, relative to the library. */
  location: string;
  inCatalog: boolean;
  /** Set if the task has a production version, which can be older than the copy in Test. */
  production?: { version?: string };
  /** Newest run in the task's own environment. */
  lastRun?: RunRecord;
  /** Finished runs in the task's own environment. */
  runCounts: { success: number; failed: number };
  issues: Issue[];
}

export interface TaskList {
  tasks: TaskSummary[];
  /** Problems that don't belong to a listed task. */
  issues: Issue[];
}

/** Something that the user can enter before a task starts. */
export interface TaskParameter {
  /** The task receives it as `--name value`. */
  name: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'month' | 'list';
  required: boolean;
  /** For a date also today or yesterday, and for a month also this-month or last-month. */
  default?: string;
  /** How the task expects a date or a month, such as MM-YYYY. Absent for YYYY-MM-DD and YYYY-MM. */
  format?: string;
  /** Only for a list. */
  options?: { value: string; label: string }[];
  help?: string;
}

/** A parameter of a run, with the value that the task received. */
export interface RunParameter {
  name: string;
  label: string;
  value: string;
  /** The words that the user chose in a list, if they differ from the value. */
  text?: string;
}

export interface TaskManifest {
  effortTime?: string;
  sharedDependencies: SharedDependency[];
  storageDependencies: { storageId: string; entities: string[]; access: string[] }[];
  failureProtocol: Record<string, string>;
  parameters: TaskParameter[];
}

/** A status that a task can move to from its current one. */
export interface NextStep {
  /** DRAFT means starting an update of a deployed task, and ACTIVE means deploying it. */
  status: 'DRAFT' | 'IN_DEVELOPMENT' | 'VALIDATED' | 'ACTIVE' | 'DEPRECATED';
  /** Why the step isn't possible right now. */
  blockedBy?: string;
}

export interface TaskDetail extends TaskSummary {
  /** Full path of the task folder. */
  folder: string;
  /** Raw Markdown of task-definition.md. */
  definition?: string;
  /** Raw Markdown of automation-doc.md. */
  automationDoc?: string;
  /** Raw YAML of manifest.yaml. */
  manifestText?: string;
  manifest?: TaskManifest;
  /** Environments in which the task can be started. Empty for a deprecated task. */
  runnableIn: Environment[];
  /** What to ask before a run. The version in each environment can have its own parameters. */
  parameters: Partial<Record<Environment, TaskParameter[]>>;
  /** Absent for a task that isn't in the catalog, or has reached the end of its lifecycle. */
  nextStep?: NextStep;
  /** A less common step: retiring a deployed task, or validating a task again. */
  otherStep?: NextStep;
  /** Set while a deployed task is updated. The update can be given up unless it says why not. */
  cancelUpdate?: Pick<NextStep, 'blockedBy'>;
  /** Shared libraries of the task that must be published before it can be deployed. */
  unpublishedLibraries: string[];
}

export interface Registry {
  storageNodes: { id: string; properties: Record<string, unknown> }[];
  entities: { id: string; kind: string; properties: Record<string, unknown> }[];
  allowedValues: { title: string; values: { value: string; meaning: string }[] }[];
  issues: Issue[];
}

export type VersionBump = 'major' | 'minor' | 'patch';

/** A folder under shared/, with its published versions. */
export interface SharedLibrary {
  /** The folder that holds the library, such as "clients". */
  category: string;
  name: string;
  /** Without an unversioned folder, there is nothing to publish from. */
  hasDevelopmentFolder: boolean;
  /** Newest first. */
  versions: string[];
}

/** What the user enters to add a task to the catalog. */
export interface TaskRegistration {
  id: string;
  name: string;
  version: string;
  complexityTier: string;
  owner: string;
  trigger: string;
  businessGoal: string;
  successMetric: string;
}

/** The result of one framework script. */
export interface ActionRecord {
  id: string;
  /** For example "Approve Daily Sales Summary". */
  title: string;
  startedAt: string;
  command: string;
  /** The JSON that the script received in a file, if any. */
  payload?: string;
  /** Absent if the script couldn't start, or took too long. */
  exitCode?: number;
  output: string;
  succeeded: boolean;
}

/** Which data may have changed on disk. */
export type ChangeKind = 'tasks' | 'runs' | 'registry';

export interface TierAdapter {
  listTasks(): Promise<TaskList>;
  getTask(taskId: string): Promise<TaskDetail>;
  /** Returns the folder to start a task from. Throws if the task can't be run there. */
  getRunFolder(task: TaskSummary, environment: Environment): Promise<string>;
  /** The parameters of the task in a folder. Throws if they can't be read. */
  getParameters(folder: string): Promise<TaskParameter[]>;
  listRuns(filter?: RunFilter): Promise<RunRecord[]>;
  getRegistry(): Promise<Registry>;
  listLibraries(): Promise<SharedLibrary[]>;
  /** Calls `onChange` after files change. Returns a function that stops watching. */
  watch(onChange: (kinds: ChangeKind[]) => void): () => Promise<void>;
}
