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
import { CATALOG_FILE, parseCatalog } from './catalog';
import { isFolder, readText } from './files';

const required = (label: string) => z.string().trim().min(1, `${label} is missing.`);
const registrationSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9]+(-[a-z0-9]+)*$/,
      'The task ID can only have lowercase letters, numbers, and single hyphens, like daily-report.',
    ),
  name: required('The name'),
  version: z
    .string()
    .trim()
    .regex(/^\d+\.\d+\.\d+$/, 'The version must look like 1.0.0.'),
  complexityTier: z.enum(['SIMPLE', 'MID_COMPLEX', 'COMPLEX'], 'Choose a complexity.'),
  owner: required('The owner'),
  trigger: z.enum(['MANUAL', 'SCHEDULE', 'EVENT'], 'Choose a trigger.'),
  businessGoal: required('The goal'),
  successMetric: required('The success measure'),
});

const STEP_VERBS: Record<NextStep['status'], string> = {
  APPROVED: 'Approve',
  IN_DEVELOPMENT: 'Start development of',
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
    const result = registrationSchema.safeParse(input);
    if (!result.success) {
      throw new Error(result.error.issues.map(({ message }) => message).join('\n'));
    }
    const task = result.data;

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

  /** Moves a task to `status`, which must be the task's next step. */
  async advance(taskId: string, status: string): Promise<PlannedAction> {
    const task = await this.adapter.getTask(taskId);
    const { nextStep } = task;
    if (!nextStep || nextStep.status !== status) {
      throw new Error('The task’s status has changed. Check the task and try again.');
    }
    if (nextStep.blockedBy) throw new Error(nextStep.blockedBy);
    const title = `${STEP_VERBS[nextStep.status]} ${task.name}`;
    if (nextStep.status === 'ACTIVE') {
      const production = `Production/${taskId}`;
      const replaces = await isFolder(path.join(this.workspace.libraryPath, production));
      const effect =
        `This copies ${task.location} to ${production} and makes the task active.` +
        (replaces ? ' It replaces files that are already there, and can’t be undone.' : '');
      return { title, effect, script: 'deploy-task.js', args: [taskId] };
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
