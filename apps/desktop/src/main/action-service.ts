import { isDeepStrictEqual } from 'node:util';
import {
  ActionRunner,
  BaseActions,
  BaseAdapter,
  checkTestRun,
  commandText,
  findNode,
  payloadText,
  type ActionLog,
  type ChangePreview,
  type ChangeSource,
  type PlannedAction,
  type RunManager,
  type SessionManager,
  type TaskActions,
  type TaskChange,
  type ValidationStore,
} from '@gaf/console-core';
import type {
  ActionRecord,
  TaskRegistration,
  TierAdapter,
  ValidationCheck,
  ValidationState,
  VersionBump,
  Workspace,
} from '@gaf/console-core/ipc';
import { confirm } from './run-service';
import type { WorkspaceService } from './workspace-service';

type Folders = Pick<Workspace, 'brainPath' | 'libraryPath'>;

/** An action on one workspace, which stays the same if the user opens another one meanwhile. */
interface Plan {
  workspace: Folders;
  make: () => Promise<PlannedAction>;
  /** What the app has to remember after the script succeeded. */
  onSuccess?: () => Promise<void>;
}

const STATUS_NAMES = {
  DRAFT: 'Draft',
  IN_DEVELOPMENT: 'In development',
  VALIDATED: 'Validated',
} as const;

const TEST_RUNS: Record<ValidationState['testRun'], string> = {
  none: 'The task hasn’t run in Test yet.',
  outdated: 'The code changed after the last run in Test.',
  failed: 'The last run in Test failed.',
  unfinished: 'The last run in Test has no result yet.',
  success: 'The last run in Test succeeded.',
};
const RESULTS: Record<ValidationCheck['result'], string> = {
  pass: 'Passed',
  fail: 'Failed',
  'not-applicable': 'Not applicable',
};

/** Changes the workspace through the framework's scripts, after the user confirms each one. */
export class ActionService implements TaskActions {
  readonly #runner = new ActionRunner();

  constructor(
    private readonly log: ActionLog,
    private readonly workspaces: WorkspaceService,
    private readonly runs: RunManager,
    private readonly validations: ValidationStore,
    /** Read when needed, because sessions also use this service. */
    private readonly sessions: () => SessionManager,
    private readonly onChange: () => void,
  ) {}

  list(): Promise<ActionRecord[]> {
    return this.log.list(this.workspaces.active.brainPath);
  }

  register(task: TaskRegistration): Promise<ActionRecord | null> {
    const { active: workspace, adapter } = this.workspaces;
    const actions = new BaseActions(workspace, adapter);
    return this.#perform({ workspace, make: () => actions.register(task) });
  }

  advance(taskId: string, status: string): Promise<ActionRecord | null> {
    const { active, adapter } = this.workspaces;
    return this.#perform(this.#planStatus(active, adapter, taskId, status));
  }

  cancelUpdate(taskId: string): Promise<ActionRecord | null> {
    const { active: workspace, adapter } = this.workspaces;
    const actions = new BaseActions(workspace, adapter);
    const { libraryPath } = workspace;
    return this.#perform({
      workspace,
      make: async () => {
        const action = await actions.cancelUpdate(taskId);
        // Changes to the definition don't have to be approved to be given up.
        await this.sessions().checkAdvance(libraryPath, taskId, { approvesDefinition: true });
        return action;
      },
      onSuccess: () => this.sessions().setApproved(libraryPath, taskId, false),
    });
  }

  publish(category: string, name: string, bump: VersionBump): Promise<ActionRecord | null> {
    const { active: workspace, adapter } = this.workspaces;
    const actions = new BaseActions(workspace, adapter);
    return this.#perform({ workspace, make: () => actions.publish(category, name, bump) });
  }

  validation(taskId: string): Promise<ValidationState> {
    const { active, adapter } = this.workspaces;
    return this.#readValidation(active, adapter, taskId);
  }

  async preview(source: ChangeSource, change: TaskChange): Promise<ChangePreview> {
    const action = await this.#planFor(source, change).make();
    const adapter = this.#adapterOf(source);
    const details = [{ label: 'Command', text: commandText(action) }];
    const payload = payloadText(action);
    if (payload) details.push({ label: 'payload.json', text: payload });
    if (change.kind === 'register') {
      const summary = `Claude wants to register ${source.task.name} as a draft`;
      return { summary, reason: action.effect, details };
    }
    if (change.status === 'IN_DEVELOPMENT') {
      const { definition = '' } = await adapter.getTask(source.task.id);
      details.unshift({ label: 'The definition that you approve', text: definition });
    }
    if (change.status === 'VALIDATED') {
      const { checks } = await this.#readValidation(source, adapter, source.task.id);
      const text = checks
        .map(({ name, result, evidence }) => `${RESULTS[result]}: ${name}\n${evidence}`)
        .join('\n\n');
      details.unshift({ label: 'Validation report', text });
    }
    const summary = `Claude wants to change the status to “${STATUS_NAMES[change.status]}”`;
    return { summary, reason: action.effect, details };
  }

  async run(source: ChangeSource, change: TaskChange): Promise<string> {
    const plan = this.#planFor(source, change);
    const { output, succeeded } = await this.#execute(plan, await plan.make());
    if (!succeeded) throw new Error(output);
    return output;
  }

  async saveReport({ libraryPath, task }: ChangeSource, checks: ValidationCheck[]): Promise<void> {
    await this.validations.saveReport(libraryPath, task.id, checks);
    this.onChange();
  }

  /** The session's own workspace, which may not be the open one. */
  #adapterOf({ brainPath, libraryPath }: Folders): TierAdapter {
    return new BaseAdapter({ brainPath, libraryPath }, Date.now, () => this.runs.list(libraryPath));
  }

  #planFor(source: ChangeSource, change: TaskChange): Plan {
    const { task, sessionId, brainPath, libraryPath } = source;
    const workspace = { brainPath, libraryPath };
    const adapter = this.#adapterOf(workspace);
    if (change.kind === 'status') {
      return this.#planStatus(workspace, adapter, task.id, change.status, sessionId);
    }
    const actions = new BaseActions(workspace, adapter);
    return { workspace, make: () => actions.registerDraft(task) };
  }

  /** The same checks for the user's buttons and for Claude, if `askingId` is its session. */
  #planStatus(
    workspace: Folders,
    adapter: TierAdapter,
    taskId: string,
    status: string,
    askingId?: string,
  ): Plan {
    const { libraryPath } = workspace;
    const actions = new BaseActions(workspace, adapter);
    const make = async () => {
      const action = await actions.advance(taskId, status);
      await this.sessions().checkAdvance(libraryPath, taskId, {
        approvesDefinition: status === 'DRAFT' || status === 'IN_DEVELOPMENT',
        ...(askingId && { askingId }),
      });
      if (status === 'ACTIVE') this.#checkNotRunning(libraryPath, taskId);
      if (status !== 'VALIDATED' && status !== 'ACTIVE') return action;

      const { stage, testRun } = await this.#readValidation(workspace, adapter, taskId);
      if (stage === 'none') throw new Error('Validate the task with Claude first.');
      if (stage === 'outdated') {
        throw new Error('The task changed after it was validated. Validate it again.');
      }
      if (stage === 'failed') throw new Error('The validation found problems. Fix them first.');
      if (status === 'ACTIVE') {
        if (stage !== 'confirmed') throw new Error('Mark the task as validated first.');
        return action;
      }
      return { ...action, effect: `${TEST_RUNS[testRun]}\n\n${action.effect}` };
    };
    const onSuccess = async () => {
      if (status === 'VALIDATED') await this.validations.confirm(libraryPath, taskId);
      if (status === 'DRAFT' || status === 'IN_DEVELOPMENT') {
        await this.sessions().setApproved(libraryPath, taskId, status === 'IN_DEVELOPMENT');
      }
    };
    return { workspace, make, onSuccess };
  }

  /** Replacing the files of a running task could make it fail halfway. */
  #checkNotRunning(libraryPath: string, taskId: string): void {
    const isRunning = this.runs.active.some(
      (run) =>
        run.libraryPath === libraryPath &&
        run.taskId === taskId &&
        run.environment === 'production',
    );
    if (isRunning) {
      throw new Error('The production task is running. Wait until it ends, or stop it first.');
    }
  }

  async #readValidation(
    { libraryPath }: Folders,
    adapter: TierAdapter,
    taskId: string,
  ): Promise<ValidationState> {
    const [lastRun] = await adapter.listRuns({ taskId, environment: 'test', limit: 1 });
    const [state, testRun] = await Promise.all([
      this.validations.state(libraryPath, taskId),
      checkTestRun(libraryPath, taskId, lastRun),
    ]);
    return { ...state, testRun };
  }

  async #perform(plan: Plan): Promise<ActionRecord | null> {
    const action = await plan.make();
    await this.#findNode();
    const payload = payloadText(action);
    const detail = [
      action.effect,
      `This runs in ${plan.workspace.brainPath}:\n${commandText(action)}`,
      ...(payload ? [`payload.json:\n${payload}`] : []),
    ].join('\n\n');
    if (!(await confirm(`${action.title}?`, detail, 'Run'))) return null;

    // The files may have changed while the question was open.
    if (!isDeepStrictEqual(await plan.make(), action)) {
      throw new Error('The files changed in the meantime, so nothing was run. Try again.');
    }
    return this.#execute(plan, action);
  }

  async #findNode(): Promise<string> {
    const node = await findNode({ savedPath: this.workspaces.settings.settings.nodePath });
    if (node.path && node.supported) return node.path;
    throw new Error(`${node.problem} Actions need Node to run. See the Workspaces screen.`);
  }

  async #execute({ workspace, onSuccess }: Plan, action: PlannedAction): Promise<ActionRecord> {
    const record = await this.#runner.run(action, workspace, await this.#findNode());
    if (record.succeeded) await onSuccess?.();
    // A failed script may have changed some files too.
    this.onChange();
    // The script has already run, so a problem with the history must not look like a failure.
    await this.log.add(workspace.brainPath, record).catch((error: unknown) => {
      console.error('Saving the action failed:', error);
    });
    return record;
  }
}
