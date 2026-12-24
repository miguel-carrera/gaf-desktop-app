import {
  BaseActions,
  claudeEnvironment,
  findClaude,
  readDataPaths,
  type SessionManager,
  type TaskContext,
  type TurnOptions,
} from '@gaf/console-core';
import type {
  ClaudeInfo,
  NewTask,
  SessionList,
  SessionSummary,
  SessionTask,
} from '@gaf/console-core/ipc';
import { BrowserWindow, dialog, Notification } from 'electron';
import type { FileService } from './file-service';
import type { WorkspaceService } from './workspace-service';

const NOTICES: Partial<Record<SessionSummary['status'], string>> = {
  waiting: 'Claude needs your permission',
  idle: 'Claude has finished',
  failed: 'Claude couldn’t continue',
};

/** Starts Claude sessions for the UI, with the user's own Claude Code. */
export class SessionService {
  /** The last status of each session, to notice when it changes. */
  readonly #statuses = new Map<string, SessionSummary['status']>();

  constructor(
    readonly manager: SessionManager,
    private readonly workspaces: WorkspaceService,
    private readonly files: FileService,
    private readonly openSession: (id: string) => void,
  ) {}

  findClaude(): Promise<ClaudeInfo> {
    return findClaude({ savedPath: this.workspaces.settings.settings.claudePath });
  }

  async chooseClaude(): Promise<ClaudeInfo> {
    const { filePaths } = await dialog.showOpenDialog({
      properties: ['openFile', 'showHiddenFiles'],
    });
    const chosen = filePaths[0];
    if (!chosen) return this.findClaude();
    const claude = await findClaude({ savedPath: chosen });
    // Remember the choice only if it works. Otherwise the result explains the problem.
    if (claude.source === 'saved') await this.workspaces.settings.setClaudePath(chosen);
    return claude;
  }

  list(): SessionList {
    return { sessions: this.manager.list(this.workspaces.active), limits: this.manager.limits };
  }

  async start(message: string, taskId?: string): Promise<string> {
    // Read first, in case another workspace is opened meanwhile.
    const { active } = this.workspaces;
    return this.manager.start(active, message, await this.#prepare(taskId));
  }

  /** Lets Claude create a task from any text about it, such as a message from its owner. */
  async createTask(input: NewTask): Promise<string | null> {
    const { active, adapter } = this.workspaces;
    const request = input.request.trim();
    if (!request) throw new Error('Paste what you know about the task.');
    const task = await new BaseActions(active, adapter).checkNewTask(input);
    // Before the files are copied, because Claude Code may not be ready.
    const options = await this.#prepare(task.id, task);
    const folder = input.filesFolder ?? '';
    const copied = input.files?.length
      ? await this.files.copy(active, task.id, 'test', folder, input.files)
      : [];
    if (!copied) return null;
    const note = copied.length ? `\n\nInput files, already in ${folder}: ${copied.join(', ')}` : '';
    const message = `Create the task ${task.name} (${task.id}) from this text:\n\n${request}${note}`;
    return this.manager.start(active, message, options);
  }

  async send(id: string, message: string): Promise<void> {
    await this.manager.send(id, message, await this.#prepareFor(id));
  }

  async approveDefinition(id: string, definition: string): Promise<void> {
    await this.manager.approveDefinition(id, definition, await this.#prepareFor(id));
  }

  /** Tells the user that a session needs them, unless they are using the app. */
  notifyIfAway({ id, title, status }: SessionSummary): void {
    const previous = this.#statuses.get(id);
    this.#statuses.set(id, status);
    const notice = NOTICES[status];
    if (!notice || status === previous || BrowserWindow.getFocusedWindow()) return;
    const notification = new Notification({ title: notice, body: title });
    notification.on('click', () => this.openSession(id));
    notification.show();
  }

  #prepareFor(id: string): Promise<TurnOptions> {
    // The session's task is looked up in the open workspace, so it must be the session's own.
    if (!this.list().sessions.some((session) => session.id === id)) {
      throw new Error('This session belongs to another workspace. Open that workspace first.');
    }
    const task = this.manager.taskOf(id);
    return this.#prepare(task?.id, task);
  }

  /** `newTask` is the task of a session that may not have created its files yet. */
  async #findTask(taskId: string, newTask?: SessionTask): Promise<TaskContext> {
    const { tasks } = await this.workspaces.adapter.listTasks();
    const task = tasks.find(({ id }) => id === taskId);
    const { brainPath, libraryPath } = this.workspaces.active;
    // A mistake in the definition must not stop a session, because Claude can correct it.
    const dataPaths = await readDataPaths(brainPath, libraryPath, taskId).catch(() => undefined);
    if (!task && newTask) return { ...newTask, status: 'NEW', dataPaths };
    if (!task) throw new Error(`Task not found: ${taskId}`);
    return { id: task.id, name: task.name, status: task.status, dataPaths };
  }

  async #prepare(taskId?: string, newTask?: SessionTask): Promise<TurnOptions> {
    const task = taskId === undefined ? undefined : await this.#findTask(taskId, newTask);
    const claude = await this.findClaude();
    if (!claude.path || !claude.supported) {
      throw new Error(claude.problem ?? 'Claude Code is not installed, or it could not be found.');
    }
    if (!claude.payment) throw new Error(claude.problem ?? 'Sign in to Claude Code first.');
    return { programPath: claude.path, env: claudeEnvironment(), task };
  }
}
