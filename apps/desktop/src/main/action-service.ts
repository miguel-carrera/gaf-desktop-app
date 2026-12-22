import { isDeepStrictEqual } from 'node:util';
import {
  ActionRunner,
  BaseActions,
  commandText,
  findNode,
  payloadText,
  type ActionLog,
  type PlannedAction,
  type RunManager,
  type SessionManager,
} from '@gaf/console-core';
import type { ActionRecord, TaskRegistration, VersionBump } from '@gaf/console-core/ipc';
import { confirm } from './run-service';
import type { WorkspaceService } from './workspace-service';

/** Changes the workspace through the framework's scripts, after the user confirms each one. */
export class ActionService {
  readonly #runner = new ActionRunner();

  constructor(
    private readonly log: ActionLog,
    private readonly workspaces: WorkspaceService,
    private readonly runs: RunManager,
    private readonly sessions: SessionManager,
    private readonly onChange: () => void,
  ) {}

  list(): Promise<ActionRecord[]> {
    return this.log.list(this.workspaces.active.brainPath);
  }

  register(task: TaskRegistration): Promise<ActionRecord | null> {
    return this.#perform((actions) => actions.register(task));
  }

  advance(taskId: string, status: string): Promise<ActionRecord | null> {
    return this.#perform(async (actions) => {
      const action = await actions.advance(taskId, status);
      const { libraryPath } = this.workspaces.active;
      await this.sessions.checkAdvance(libraryPath, taskId);
      const isRunning = this.runs.active.some(
        (run) =>
          run.libraryPath === libraryPath &&
          run.taskId === taskId &&
          run.environment === 'production',
      );
      // Replacing the files of a running task could make it fail halfway.
      if (status === 'ACTIVE' && isRunning) {
        throw new Error('The production task is running. Wait until it ends, or stop it first.');
      }
      return action;
    });
  }

  publish(category: string, name: string, bump: VersionBump): Promise<ActionRecord | null> {
    return this.#perform((actions) => actions.publish(category, name, bump));
  }

  async #perform(
    plan: (actions: BaseActions) => Promise<PlannedAction>,
  ): Promise<ActionRecord | null> {
    // Kept for the whole action, in case another workspace is opened meanwhile.
    const { active: workspace, adapter, settings } = this.workspaces;
    const actions = new BaseActions(workspace, adapter);
    const action = await plan(actions);

    const node = await findNode({ savedPath: settings.settings.nodePath });
    if (!node.path || !node.supported) {
      throw new Error(`${node.problem} Actions need Node to run. See the Workspaces screen.`);
    }

    const payload = payloadText(action);
    const detail = [
      action.effect,
      `This runs in ${workspace.brainPath}:\n${commandText(action)}`,
      ...(payload ? [`payload.json:\n${payload}`] : []),
    ].join('\n\n');
    if (!(await confirm(`${action.title}?`, detail, 'Run'))) return null;

    // The files may have changed while the question was open.
    if (!isDeepStrictEqual(await plan(actions), action)) {
      throw new Error('The files changed in the meantime, so nothing was run. Try again.');
    }
    const record = await this.#runner.run(action, workspace, node.path);
    // A failed script may have changed some files too.
    this.onChange();
    // The script has already run, so a problem with the history must not look like a failure.
    await this.log.add(workspace.brainPath, record).catch((error: unknown) => {
      console.error('Saving the action failed:', error);
    });
    return record;
  }
}
