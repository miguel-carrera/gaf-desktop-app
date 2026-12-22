import path from 'node:path';
import type {
  ChangeKind,
  Environment,
  Issue,
  Registry,
  RunFilter,
  RunRecord,
  SharedLibrary,
  TaskDetail,
  TaskList,
  TaskManifest,
  TaskParameter,
  TaskSummary,
  TierAdapter,
  Workspace,
} from '../adapter/types';
import { resolveInside } from '../paths';
import { mergeRuns } from '../runs/merge';
import type { ConsoleRun } from '../runs/run-manager';
import { CATALOG_FILE, parseCatalog, type CatalogEntry } from './catalog';
import { errorMessage, isFile, isFolder, listFolder, readText } from './files';
import { findUnpublished, isPublished, listLibraries } from './libraries';
import { findMissingParts, fullVersion, tierSchema, triggerSchema } from './definition';
import { findCancelUpdate, findNextSteps, supportsValidated } from './lifecycle';
import { parseParameters } from './parameters';
import { parseManifest, parseTaskDefinition, type TaskDefinition } from './task-files';
import { readRegistry } from './registry';
import { findLogFolders, RunLogReader } from './runs';
import { watchWorkspace } from './watch';

const ENVIRONMENT_FOLDERS = { test: 'Test', production: 'Production' } as const;
const LIFECYCLE_STATUSES = new Set([
  'DRAFT',
  'APPROVED',
  'IN_DEVELOPMENT',
  'VALIDATED',
  'ACTIVE',
  'DEPRECATED',
]);

interface TaskFolder {
  definitionText?: string;
  definition?: TaskDefinition;
  manifestText?: string;
  manifest?: TaskManifest;
  issues: Issue[];
}

/** Reads a base-tier workspace: flat files in the Brain and the automations library. */
/**
 * What the definition says about a draft. The catalog only follows when the user approves it, so
 * until then it can still say "TODO".
 */
function draftValues(
  status: string,
  definition: TaskDefinition | undefined,
): Partial<
  Pick<TaskSummary, 'owner' | 'businessGoal' | 'successMetric' | 'complexityTier' | 'trigger'>
> {
  if (!definition || (status !== 'DRAFT' && status !== 'APPROVED')) return {};
  const field = (key: string) => definition.fields.get(key)?.trim();
  const owner = field('OWNER');
  const businessGoal = field('BUSINESS_GOAL');
  const successMetric = field('SUCCESS_METRIC');
  const complexityTier = tierSchema.safeParse(field('COMPLEXITY_TIER')).data;
  const trigger = triggerSchema.safeParse(field('TRIGGER')).data;
  return {
    ...(owner && { owner }),
    ...(businessGoal && { businessGoal }),
    ...(successMetric && { successMetric }),
    ...(complexityTier && { complexityTier }),
    ...(trigger && { trigger }),
  };
}

export class BaseAdapter implements TierAdapter {
  readonly #brain: string;
  readonly #library: string;
  readonly #logs: RunLogReader;
  readonly #now: () => number;
  readonly #consoleRuns: () => ConsoleRun[];
  readonly #productionOnly: boolean;

  constructor(
    workspace: Pick<Workspace, 'brainPath' | 'libraryPath'>,
    now: () => number = Date.now,
    /** Runs that the app started in this library. */
    consoleRuns: () => ConsoleRun[] = () => [],
    /** Describes a task that is being updated as it is in production, for users who only run it. */
    productionOnly = false,
  ) {
    this.#brain = workspace.brainPath;
    this.#library = workspace.libraryPath;
    this.#logs = new RunLogReader(workspace.libraryPath);
    this.#now = now;
    this.#consoleRuns = consoleRuns;
    this.#productionOnly = productionOnly;
  }

  async listTasks(): Promise<TaskList> {
    const catalogText = await readText(path.join(this.#brain, CATALOG_FILE));
    if (catalogText === undefined) throw new Error(`The task catalog is missing: ${CATALOG_FILE}`);
    const catalog = parseCatalog(catalogText);

    const [{ runs, issues: logIssues }, uncataloged] = await Promise.all([
      this.#readRuns(),
      this.#findUncatalogedTasks(catalog.ids),
    ]);
    const runsByTask = Map.groupBy(runs, (run) => `${run.environment}/${run.taskId}`);
    const runsOf = (id: string, environment: Environment) =>
      runsByTask.get(`${environment}/${id}`) ?? [];

    const tasks = await Promise.all([
      ...[...catalog.entries].map(async ([id, original]) => {
        const entry = this.#productionOnly ? await this.#asInProduction(id, original) : original;
        return this.#readCatalogTask(id, entry, runsOf(id, entry.environment));
      }),
      ...uncataloged.map(({ id, environment }) =>
        this.#readUncatalogedTask(id, environment, runsOf(id, environment)),
      ),
    ]);
    return { tasks, issues: [...catalog.issues, ...logIssues] };
  }

  async getTask(taskId: string): Promise<TaskDetail> {
    const { tasks } = await this.listTasks();
    const task = tasks.find(({ id }) => id === taskId);
    if (!task) throw new Error(`Task not found: ${taskId}`);

    const folder = resolveInside(this.#library, task.location);
    if (!folder)
      return {
        ...task,
        folder: '',
        runnableIn: [],
        parameters: {},
        unpublishedLibraries: [],
      };
    const [
      { definitionText, manifestText, manifest },
      automationDoc,
      runnableIn,
      validatedIsSupported,
      hasTestCopy,
    ] = await Promise.all([
      this.#readTaskFolder(folder, task.location),
      readText(path.join(folder, 'automation-doc.md')),
      this.#findRunnable(task),
      supportsValidated(this.#brain),
      isFolder(path.join(this.#library, 'Test', task.id)),
    ]);
    const unpublishedLibraries = await findUnpublished(this.#library, manifest);
    const parameters: TaskDetail['parameters'] = {};
    for (const environment of runnableIn) {
      // If they can't be read, starting the task explains why.
      const found = this.getRunFolder(task, environment).then((run) => this.getParameters(run));
      parameters[environment] = await found.catch(() => []);
    }
    const steps = findNextSteps(task, {
      missingParts: findMissingParts(definitionText ?? ''),
      unpublishedLibraries,
      validatedIsSupported,
      hasTestCopy,
    });
    return {
      ...task,
      folder,
      runnableIn,
      parameters,
      unpublishedLibraries,
      ...steps,
      ...(await findCancelUpdate(this.#brain, task)),
      ...(definitionText !== undefined && { definition: definitionText }),
      ...(automationDoc !== undefined && { automationDoc }),
      ...(manifestText !== undefined && { manifestText }),
      ...(manifest && { manifest }),
    };
  }

  async getRunFolder(task: TaskSummary, environment: Environment): Promise<string> {
    if (task.status === 'DEPRECATED') throw new Error('This task is deprecated.');
    // While a deployed task is updated, the catalog can call its copy in Test "production".
    const other = ENVIRONMENT_FOLDERS[environment === 'test' ? 'production' : 'test'];
    const location =
      task.environment === environment && !task.location.startsWith(`${other}/`)
        ? task.location
        : `${ENVIRONMENT_FOLDERS[environment]}/${task.id}`;
    const folder = resolveInside(this.#library, location);
    if (!folder || !(await isFile(path.join(folder, 'run.js')))) {
      throw new Error(`The task has no run.js in ${location}.`);
    }
    return folder;
  }

  async getParameters(folder: string): Promise<TaskParameter[]> {
    const content = await readText(path.join(folder, 'manifest.yaml'));
    try {
      return parseParameters(content ?? '');
    } catch (error) {
      throw new Error(`The parameters in manifest.yaml can't be read: ${errorMessage(error)}`, {
        cause: error,
      });
    }
  }

  async listRuns({ taskId, environment, limit }: RunFilter = {}): Promise<RunRecord[]> {
    const { runs } = await this.#readRuns();
    return runs
      .filter(
        (run) =>
          (taskId === undefined || run.taskId === taskId) &&
          (environment === undefined || run.environment === environment),
      )
      .slice(0, limit);
  }

  getRegistry(): Promise<Registry> {
    return readRegistry(this.#brain);
  }

  listLibraries(): Promise<SharedLibrary[]> {
    return listLibraries(this.#library);
  }

  watch(onChange: (kinds: ChangeKind[]) => void): () => Promise<void> {
    return watchWorkspace(
      this.#brain,
      this.#library,
      () => findLogFolders(this.#library),
      onChange,
    );
  }

  async #readRuns() {
    // Taken before the logs are read. The other way around, a run that ends in between would have
    // an unfinished log but an ended process, and look interrupted.
    const consoleRuns = this.#consoleRuns();
    const { runs, issues } = await this.#logs.read(this.#now());
    return { runs: mergeRuns(runs, consoleRuns), issues };
  }

  async #findRunnable(task: TaskSummary): Promise<Environment[]> {
    const found = await Promise.all(
      (['test', 'production'] as const).map((environment) =>
        this.getRunFolder(task, environment).then(
          () => [environment],
          () => [],
        ),
      ),
    );
    return found.flat();
  }

  /** The version in production, if there is one. */
  async #readProduction(id: string) {
    const folder = resolveInside(this.#library, `Production/${id}`);
    if (!folder || !(await isFolder(folder))) return undefined;
    const content = await readText(path.join(folder, 'task-definition.md')).catch(() => undefined);
    return parseTaskDefinition(content ?? '');
  }

  async #productionOf(id: string): Promise<Pick<TaskSummary, 'production'>> {
    const definition = await this.#readProduction(id);
    const version = definition?.fields.get('VERSION');
    return definition ? { production: { ...(version && { version: fullVersion(version) }) } } : {};
  }

  /** Compares what the catalog says is live with the Production folder, which is what runs. */
  async #checkProduction(id: string, { production }: CatalogEntry): Promise<Issue[]> {
    if (production?.status !== 'ACTIVE') return [];
    const found = (await this.#productionOf(id)).production;
    if (found && (!found.version || found.version === fullVersion(production.version))) return [];
    return [
      {
        code: 'production-mismatch',
        message:
          `The catalog says that version ${production.version} is in production, but ` +
          (found
            ? `Production/${id} has version ${found.version}.`
            : `Production/${id} doesn't exist.`),
        file: `Production/${id}`,
      },
    ];
  }

  async #asInProduction(id: string, entry: CatalogEntry): Promise<CatalogEntry> {
    if (entry.status === 'ACTIVE' || entry.status === 'DEPRECATED') return entry;
    const definition = await this.#readProduction(id);
    if (!definition) return entry;
    const field = (key: string, fallback: string) => definition.fields.get(key) ?? fallback;
    return {
      ...entry,
      name: definition.name ?? entry.name,
      version: fullVersion(field('VERSION', entry.version)),
      status: 'ACTIVE',
      environment: 'production',
      location: `Production/${id}`,
      owner: field('OWNER', entry.owner),
      trigger: field('TRIGGER', entry.trigger),
      business_goal: field('BUSINESS_GOAL', entry.business_goal),
      success_metric: field('SUCCESS_METRIC', entry.success_metric),
    };
  }

  async #readCatalogTask(id: string, entry: CatalogEntry, runs: RunRecord[]): Promise<TaskSummary> {
    const issues: Issue[] = [];
    let draft: ReturnType<typeof draftValues> = {};
    if (!LIFECYCLE_STATUSES.has(entry.status)) {
      issues.push({
        code: 'unknown-status',
        message: `The catalog uses an unknown status: ${entry.status}`,
        file: CATALOG_FILE,
      });
    }

    issues.push(...(await this.#checkProduction(id, entry)));

    const folder = resolveInside(this.#library, entry.location);
    if (!folder) {
      issues.push({
        code: 'missing-folder',
        message: `The catalog location is outside the automations library: ${entry.location}`,
        file: CATALOG_FILE,
      });
    } else if (!(await isFolder(folder))) {
      issues.push({
        code: 'missing-folder',
        message: `The task is in the catalog, but its folder doesn't exist: ${entry.location}`,
        file: entry.location,
      });
    } else {
      const files = await this.#readTaskFolder(folder, entry.location);
      draft = draftValues(entry.status, files.definition);
      issues.push(
        ...files.issues,
        ...this.#checkDefinitionStatus(entry, files.definition),
        ...(await this.#checkLibraries(entry, files.manifest)),
      );
    }

    return {
      id,
      name: entry.name,
      version: entry.version,
      status: entry.status,
      environment: entry.environment,
      complexityTier: entry.complexity_tier,
      owner: entry.owner,
      trigger: entry.trigger,
      businessGoal: entry.business_goal,
      successMetric: entry.success_metric,
      ...(entry.registered_at && { registeredAt: entry.registered_at }),
      location: entry.location,
      inCatalog: true,
      ...draft,
      ...(await this.#productionOf(id)),
      ...summarizeRuns(runs),
      issues,
    };
  }

  /** Describes a task that only exists as a folder, using its own definition file. */
  async #readUncatalogedTask(
    id: string,
    environment: Environment,
    runs: RunRecord[],
  ): Promise<TaskSummary> {
    const location = `${ENVIRONMENT_FOLDERS[environment]}/${id}`;
    const files = await this.#readTaskFolder(path.join(this.#library, location), location);
    const field = (key: string) => files.definition?.fields.get(key) ?? '';
    return {
      id,
      name: files.definition?.name ?? id,
      version: field('VERSION'),
      status: field('STATUS'),
      environment,
      complexityTier: field('COMPLEXITY_TIER'),
      owner: field('OWNER'),
      trigger: field('TRIGGER'),
      businessGoal: field('BUSINESS_GOAL'),
      successMetric: field('SUCCESS_METRIC'),
      location,
      inCatalog: false,
      ...(await this.#productionOf(id)),
      ...summarizeRuns(runs),
      issues: [
        {
          code: 'not-in-catalog',
          message: `The task has a folder, but it isn't in the catalog: ${location}`,
          file: location,
        },
        ...files.issues,
      ],
    };
  }

  async #findUncatalogedTasks(catalogIds: Set<string>) {
    const found = new Map<string, Environment>();
    // Production is read last, so a task in both folders is listed once, as production.
    for (const environment of ['test', 'production'] as const) {
      const folder = path.join(this.#library, ENVIRONMENT_FOLDERS[environment]);
      for (const entry of await listFolder(folder)) {
        const isTask = entry.isDirectory() && !entry.name.startsWith('.');
        if (isTask && !catalogIds.has(entry.name)) found.set(entry.name, environment);
      }
    }
    return [...found].map(([id, environment]) => ({ id, environment }));
  }

  async #readTaskFolder(folder: string, location: string): Promise<TaskFolder> {
    const result: TaskFolder = { issues: [] };
    const read = async (name: string): Promise<string | undefined> => {
      const file = `${location}/${name}`;
      try {
        const content = await readText(path.join(folder, name));
        if (content === undefined) {
          result.issues.push({ code: 'missing-file', message: `${name} is missing.`, file });
        }
        return content;
      } catch (error) {
        const message = `${name} can't be read: ${errorMessage(error)}`;
        result.issues.push({ code: 'invalid-file', message, file });
        return undefined;
      }
    };

    const definitionText = await read('task-definition.md');
    if (definitionText !== undefined) {
      result.definitionText = definitionText;
      result.definition = parseTaskDefinition(definitionText);
    }
    const manifestText = await read('manifest.yaml');
    if (manifestText !== undefined) {
      result.manifestText = manifestText;
      try {
        result.manifest = parseManifest(manifestText);
      } catch (error) {
        result.issues.push({
          code: 'invalid-file',
          message: `manifest.yaml can't be read: ${errorMessage(error)}`,
          file: `${location}/manifest.yaml`,
        });
      }
    }
    return result;
  }

  #checkDefinitionStatus(entry: CatalogEntry, definition: TaskDefinition | undefined): Issue[] {
    if (!definition) return [];
    const status = definition.fields.get('STATUS');
    if (status === entry.status) return [];
    return [
      {
        code: 'status-mismatch',
        message:
          `The catalog says ${entry.status}, but task-definition.md says ${status ?? 'nothing'}. ` +
          'Older versions of register-task.js update only the catalog, so task-definition.md ' +
          'may be out of date.',
        file: `${entry.location}/task-definition.md`,
      },
    ];
  }

  async #checkLibraries(entry: CatalogEntry, manifest: TaskManifest | undefined): Promise<Issue[]> {
    const issues: Issue[] = [];
    const file = `${entry.location}/manifest.yaml`;
    const isProduction = entry.location.startsWith(`${ENVIRONMENT_FOLDERS.production}/`);
    for (const { folder } of manifest?.sharedDependencies ?? []) {
      const library = resolveInside(path.join(this.#library, 'shared'), folder);
      if (!library || !(await isFolder(library))) {
        const message = `The task uses a shared library that doesn't exist: ${folder}`;
        issues.push({ code: 'missing-library', message, file });
      } else if (isProduction && !isPublished(folder)) {
        const message = `The task is in production, but uses an unpublished library: ${folder}`;
        issues.push({ code: 'unpublished-library', message, file });
      }
    }
    return issues;
  }
}

/** Expects the newest run first. */
function summarizeRuns(runs: RunRecord[]): Pick<TaskSummary, 'lastRun' | 'runCounts'> {
  const count = (status: RunRecord['status']) => runs.filter((run) => run.status === status).length;
  return {
    ...(runs[0] && { lastRun: runs[0] }),
    runCounts: { success: count('success'), failed: count('failed') },
  };
}
