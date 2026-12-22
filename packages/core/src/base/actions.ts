import path from 'node:path';
import { z } from 'zod';
import type { PlannedAction } from '../actions/action-runner';
import type {
  NextStep,
  TaskRegistration,
  TierAdapter,
  VersionBump,
  Workspace,
} from '../adapter/types';
import { CATALOG_FILE, parseCatalog, type CatalogEntry } from './catalog';
import { fullVersion, tierSchema, triggerSchema } from './definition';
import { isFolder, readText } from './files';
import { parseTaskDefinition } from './task-files';

const required = (label: string) => z.string().trim().min(1, `${label} is missing.`);
const versionSchema = z
  .string()
  .trim()
  .regex(/^\d+\.\d+\.\d+$/, 'The version must look like 1.0.0.');
const newTaskSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9]+(-[a-z0-9]+)*$/,
      'The task ID can only have lowercase letters, numbers, and single hyphens, like daily-report.',
    ),
  name: required('The name'),
});
const registrationSchema = newTaskSchema.extend({
  version: versionSchema,
  complexityTier: tierSchema,
  owner: required('The owner'),
  trigger: triggerSchema,
  businessGoal: required('The goal'),
  successMetric: required('The success measure'),
});

function check<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new Error(result.error.issues.map(({ message }) => message).join('\n'));
}

/** Values in the catalog that the approved definition changes, such as the version of an update. */
function findCatalogChanges(
  entry: CatalogEntry | undefined,
  definition: string,
): Record<string, string> {
  const { fields } = parseTaskDefinition(definition);
  const values: [key: string, current: string | undefined, schema: z.ZodType<string>][] = [
    [
      'VERSION',
      fullVersion(entry?.version ?? ''),
      z.string().transform(fullVersion).pipe(versionSchema),
    ],
    ['COMPLEXITY_TIER', entry?.complexity_tier, tierSchema],
    ['OWNER', entry?.owner, required('')],
    ['TRIGGER', entry?.trigger, triggerSchema],
    ['BUSINESS_GOAL', entry?.business_goal, required('')],
    ['SUCCESS_METRIC', entry?.success_metric, required('')],
  ];
  return Object.fromEntries(
    values.flatMap(([key, current, schema]) => {
      const { data } = schema.safeParse(fields.get(key));
      return data !== undefined && data !== current ? [[key.toLowerCase(), data]] : [];
    }),
  );
}

const STEP_VERBS: Record<NextStep['status'], string> = {
  DRAFT: 'Start an update of',
  IN_DEVELOPMENT: 'Approve and start development of',
  VALIDATED: 'Mark as validated:',
  ACTIVE: 'Deploy',
  DEPRECATED: 'Deprecate',
};

/**
 * Turns what the user wants into one call of a framework script. Nothing is run or changed here.
 * Each method throws if the action isn't allowed.
 */
export class BaseActions {
  constructor(
    private readonly workspace: Pick<Workspace, 'brainPath' | 'libraryPath'>,
    private readonly adapter: TierAdapter,
  ) {}

  async register(input: TaskRegistration): Promise<PlannedAction> {
    const task = check(registrationSchema, input);

    // register-task.js would change the existing task instead of refusing.
    const catalog = parseCatalog(
      (await readText(path.join(this.workspace.brainPath, CATALOG_FILE))) ?? '',
    );
    if (catalog.ids.has(task.id)) throw new Error(`The catalog already has a task ${task.id}.`);

    // A task that already has a folder keeps the status and the dependencies in its files.
    const { tasks } = await this.adapter.listTasks();
    const existing = tasks.some(({ id }) => id === task.id)
      ? await this.adapter.getTask(task.id)
      : undefined;
    return {
      title: `Register ${task.name}`,
      effect: 'This adds the task to the catalog. It doesn’t create a task folder.',
      script: 'register-task.js',
      args: [],
      payload: {
        task_id: task.id,
        name: task.name,
        version: task.version,
        status: existing?.status || 'DRAFT',
        complexity_tier: task.complexityTier,
        owner: task.owner,
        trigger: task.trigger,
        environment: existing?.environment ?? 'test',
        ...(existing?.manifest && {
          shared_dependencies: existing.manifest.sharedDependencies,
          storage_dependencies: existing.manifest.storageDependencies.map(
            ({ storageId, access }) => ({ storage_id: storageId, access }),
          ),
        }),
        business_goal: task.businessGoal,
        success_metric: task.successMetric,
      },
    };
  }

  /** Returns the name and ID of a task that doesn't exist yet, or throws if they can't be used. */
  async checkNewTask(input: { id: string; name: string }): Promise<{ id: string; name: string }> {
    const task = check(newTaskSchema, input);
    const { tasks } = await this.adapter.listTasks();
    if (tasks.some(({ id }) => id === task.id)) {
      throw new Error(`There is already a task ${task.id}. Choose another task ID.`);
    }
    return task;
  }

  /** Registers a task as a draft, from a definition that may still have gaps. */
  async registerDraft({ id, name }: { id: string; name: string }): Promise<PlannedAction> {
    const { tasks } = await this.adapter.listTasks();
    const task = tasks.find((candidate) => candidate.id === id);
    if (task?.inCatalog) throw new Error('The task is already in the catalog.');
    if (
      task?.location !== `Test/${id}` ||
      task.issues.some(({ code }) => code === 'missing-file')
    ) {
      throw new Error(`Write task-definition.md and manifest.yaml in Test/${id} first.`);
    }
    // The approval later replaces what is still missing here with the definition's values.
    const action = await this.register({
      id,
      name,
      version: versionSchema.safeParse(fullVersion(task.version)).data ?? '1.0.0',
      complexityTier: tierSchema.safeParse(task.complexityTier).data ?? 'SIMPLE',
      owner: task.owner || 'TODO',
      trigger: triggerSchema.safeParse(task.trigger).data ?? 'MANUAL',
      businessGoal: task.businessGoal || 'TODO',
      successMetric: task.successMetric || 'TODO',
    });
    return {
      ...action,
      effect: 'This adds the task to the catalog as a draft.',
      payload: { ...action.payload, status: 'DRAFT' },
    };
  }

  /** Moves a task to `status`, which must be one of the task's possible steps. */
  async advance(taskId: string, status: string): Promise<PlannedAction> {
    const task = await this.adapter.getTask(taskId);
    const step = [task.nextStep, task.otherStep].find((candidate) => candidate?.status === status);
    if (!step) throw new Error('The task’s status has changed. Check the task and try again.');
    if (step.blockedBy) throw new Error(step.blockedBy);
    const title = `${STEP_VERBS[step.status]} ${task.name}`;
    if (step.status === 'ACTIVE') {
      const production = `Production/${taskId}`;
      const replaces = await isFolder(path.join(this.workspace.libraryPath, production));
      const effect =
        `This copies ${task.location} to ${production} and makes the task active.` +
        (replaces ? ' It replaces files that are already there, and can’t be undone.' : '');
      return { title, effect, script: 'deploy-task.js', args: [taskId] };
    }
    if (step.status === 'DRAFT') {
      return {
        title,
        effect:
          'This takes the copy in Test back to draft, so the update goes through the whole ' +
          'process. The production version stays as it is until you deploy.',
        script: 'register-task.js',
        args: [],
        payload: { task_id: taskId, status, environment: 'test' },
      };
    }
    if (step.status === 'IN_DEVELOPMENT') {
      // Not the task's own values: a draft already shows what its definition says.
      const catalog = await readText(path.join(this.workspace.brainPath, CATALOG_FILE));
      const changes = findCatalogChanges(
        parseCatalog(catalog ?? '').entries.get(taskId),
        task.definition ?? '',
      );
      const development = { task_id: taskId, status };
      return {
        title,
        effect:
          'This approves the task’s definition and starts development.' +
          (Object.keys(changes).length > 0
            ? ' It also updates the catalog with what the definition says now.'
            : ''),
        script: 'register-task.js',
        args: [],
        ...(task.status === 'DRAFT'
          ? {
              payload: { task_id: taskId, status: 'APPROVED', ...changes },
              nextPayload: development,
            }
          : { payload: { ...development, ...changes } }),
      };
    }
    return {
      title,
      effect:
        'This changes the task’s status in the catalog and in its task-definition.md. ' +
        'Older versions of the framework change only the catalog.',
      script: 'register-task.js',
      args: [],
      payload: { task_id: taskId, status },
    };
  }

  /** Gives up an update of a deployed task. */
  async cancelUpdate(taskId: string): Promise<PlannedAction> {
    const { name, production, cancelUpdate } = await this.adapter.getTask(taskId);
    if (!cancelUpdate) throw new Error('The task has no update to cancel.');
    if (cancelUpdate.blockedBy) throw new Error(cancelUpdate.blockedBy);
    const version = production?.version ? `Version ${production.version}` : 'The live version';
    return {
      title: `Cancel the update of ${name}`,
      effect:
        `${version} stays in production, and the catalog describes it again. The changes in ` +
        `Test/${taskId} are kept, so the next update starts from them unless you replace that ` +
        `folder with a copy of Production/${taskId}.`,
      script: 'cancel-update.js',
      args: [taskId],
    };
  }

  async publish(category: string, name: string, bump: VersionBump): Promise<PlannedAction> {
    if (!['major', 'minor', 'patch'].includes(bump)) throw new Error('Choose a version type.');
    const library = (await this.adapter.listLibraries()).find(
      (candidate) => candidate.category === category && candidate.name === name,
    );
    if (!library?.hasDevelopmentFolder) {
      throw new Error(`There is no development folder for ${category}/${name}.`);
    }
    return {
      title: `Publish ${category}/${name}`,
      effect: `This copies the library to a new folder in shared/${category}, as the next ${bump} version.`,
      script: 'publish-library.js',
      args: [category, name, bump],
    };
  }
}
