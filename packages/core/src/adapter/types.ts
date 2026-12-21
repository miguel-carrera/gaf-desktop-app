/**
 * Data shared by every tier and by the UI. Types only: the sandboxed UI imports this file.
 */

export type Environment = 'test' | 'production';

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

export interface TaskManifest {
  effortTime?: string;
  sharedDependencies: SharedDependency[];
  storageDependencies: { storageId: string; entities: string[]; access: string[] }[];
  failureProtocol: Record<string, string>;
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
  /** Files in the task folder, relative to it. */
  files: string[];
  /** Environments in which the task can be started. Empty for a deprecated task. */
  runnableIn: Environment[];
}

export interface Registry {
  storageNodes: { id: string; properties: Record<string, unknown> }[];
  entities: { id: string; kind: string; properties: Record<string, unknown> }[];
  allowedValues: { title: string; values: { value: string; meaning: string }[] }[];
  issues: Issue[];
}

/** Which data may have changed on disk. */
export type ChangeKind = 'tasks' | 'runs' | 'registry';

export interface TierAdapter {
  listTasks(): Promise<TaskList>;
  getTask(taskId: string): Promise<TaskDetail>;
  /** Returns the folder to start a task from. Throws if the task can't be run there. */
  getRunFolder(task: TaskSummary, environment: Environment): Promise<string>;
  listRuns(filter?: RunFilter): Promise<RunRecord[]>;
  getRegistry(): Promise<Registry>;
  /** Calls `onChange` after files change. Returns a function that stops watching. */
  watch(onChange: (kinds: ChangeKind[]) => void): () => Promise<void>;
}
