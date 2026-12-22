import {
  BaseAdapter,
  checkValues,
  findNode,
  findUnfinishedRun,
  type ConsoleRun,
  type RunManager,
} from '@gaf/console-core';
import type { AppMode, Environment, RunLink } from '@gaf/console-core/ipc';
import { dialog, Notification } from 'electron';
import type { WorkspaceService } from './workspace-service';

/** Asks the user a question in a system dialog. The safe answer is the default. */
export async function confirm(message: string, detail: string, action: string): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    message,
    detail,
    buttons: [action, 'Cancel'],
    defaultId: 1,
    cancelId: 1,
  });
  return response === 0;
}

/** Runs tasks for the UI: checks what is allowed, and asks the user when it's risky. */
export class RunService {
  constructor(
    readonly manager: RunManager,
    private readonly workspaces: WorkspaceService,
    private readonly mode: AppMode,
    private readonly openRun: (link: RunLink) => void,
  ) {}

  async start(
    taskId: string,
    environment: Environment,
    values: Record<string, string> = {},
  ): Promise<string | null> {
    if (environment !== 'test' && environment !== 'production') {
      throw new Error('Unknown environment.');
    }
    if (this.mode !== 'developer' && environment !== 'production') {
      throw new Error('Only production tasks can be run in read-only mode.');
    }
    const { adapter, active, settings } = this.workspaces;
    const { tasks } = await adapter.listTasks();
    const task = tasks.find(({ id }) => id === taskId);
    if (!task) throw new Error(`Task not found: ${taskId}`);
    const folder = await adapter.getRunFolder(task, environment);
    // Read again, because the form may show an older version of the task.
    const parameters = checkValues(await adapter.getParameters(folder), values);

    const node = await findNode({ savedPath: settings.settings.nodePath });
    if (!node.path || !node.supported) {
      throw new Error(`${node.problem} Tasks need Node to run. See the Workspaces screen.`);
    }

    const unfinished = findUnfinishedRun(await adapter.listRuns({ taskId, environment }));
    if (unfinished) {
      const since = new Date(unfinished.startedAt).toLocaleString('en', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
      const confirmed = await confirm(
        `${task.name} may already be running`,
        `A run that started on ${since} has no result. It may still be running outside this app, ` +
          'or it may have stopped without saying so. Running the task twice at once can cause ' +
          'duplicate or wrong results.',
        'Run anyway',
      );
      if (!confirmed) return null;
    }

    const { libraryPath } = active;
    const { name: taskName } = task;
    const nodePath = node.path;
    return this.manager.start({
      libraryPath,
      taskId,
      taskName,
      environment,
      folder,
      nodePath,
      parameters,
    }).id;
  }

  async stop(runId: string): Promise<boolean> {
    const run = this.manager.get(runId);
    if (!run?.isAlive) return true;
    if (run.environment === 'production') {
      const confirmed = await confirm(
        `Stop ${run.taskName}?`,
        'This is a production task. If it is saving changes right now, only some of them may be saved.',
        'Stop task',
      );
      if (!confirmed) return false;
    }
    await this.manager.stop(runId);
    return true;
  }

  /** Tells the user about a run that ended badly, unless they stopped it themselves. */
  async notifyIfFailed(run: ConsoleRun): Promise<void> {
    if (run.stoppedByUser) return;
    // Its own adapter, because the user may have opened another workspace since.
    const workspace = { brainPath: '', libraryPath: run.libraryPath };
    const adapter = new BaseAdapter(workspace, Date.now, () => this.manager.list(run.libraryPath));
    const runs = await adapter.listRuns({ taskId: run.taskId, environment: run.environment });
    const result = runs.find(({ id }) => id === run.id);
    if (!result || (result.status !== 'failed' && result.status !== 'interrupted')) return;

    const notification = new Notification({
      title:
        result.status === 'failed' ? `${run.taskName} failed` : `${run.taskName} was interrupted`,
      body: result.errorMessage ?? 'The task ended without recording a result.',
    });
    notification.on('click', () => {
      this.openRun({ taskId: run.taskId, runId: run.id });
    });
    notification.show();
  }
}
