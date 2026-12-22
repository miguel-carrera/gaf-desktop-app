import { z } from 'zod';
import { checkSchema } from '../base/validation-store';
import type { PermissionRequest, SessionTask, ValidationCheck } from '../ipc/index';
import { CONSOLE_SERVER, type AgentTool } from './connector';

const PREFIX = `mcp__${CONSOLE_SERVER}__`;

/** A change of a task that Claude can ask for. Deploying and retiring are left to the user. */
export type TaskChange =
  { kind: 'register' } | { kind: 'status'; status: 'DRAFT' | 'IN_DEVELOPMENT' | 'VALIDATED' };

const statusSchema = z.enum(['DRAFT', 'IN_DEVELOPMENT', 'VALIDATED']);

/** The session that asks for a change, with its workspace. */
export interface ChangeSource {
  sessionId: string;
  brainPath: string;
  libraryPath: string;
  task: SessionTask;
}

export type ChangePreview = Required<Pick<PermissionRequest, 'summary' | 'details' | 'reason'>>;

/** Makes changes for Claude with the framework's scripts, under the same rules as the buttons. */
export interface TaskActions {
  /** Describes a change to the user. Throws if the change isn't possible now. */
  preview(source: ChangeSource, change: TaskChange): Promise<ChangePreview>;
  /** Makes the change, and returns what the script printed. Throws if that fails. */
  run(source: ChangeSource, change: TaskChange): Promise<string>;
  saveReport(source: ChangeSource, checks: ValidationCheck[]): Promise<void>;
}

/** What a tool call asks for: a change that needs the user's permission, or only a report. */
export function readToolCall(
  name: string,
  input: Record<string, unknown>,
): TaskChange | 'report' | undefined {
  switch (name) {
    case `${PREFIX}register_task`:
      return { kind: 'register' };
    case `${PREFIX}set_task_status`: {
      const status = statusSchema.safeParse(input['status']);
      return status.success ? { kind: 'status', status: status.data } : undefined;
    }
    case `${PREFIX}save_validation_report`:
      return 'report';
    default:
      return undefined;
  }
}

const statusInput = z.object({ status: statusSchema });
const reportInput = z.object({ checks: z.array(checkSchema).min(1) });

/** The tools that a task's session offers to the AI, besides its own. */
export function createConsoleTools(handlers: {
  change: (change: TaskChange) => Promise<string>;
  saveReport: (checks: ValidationCheck[]) => Promise<void>;
}): AgentTool[] {
  return [
    {
      name: 'register_task',
      description:
        'Adds this session’s task to the task catalog as a draft, with the values in its ' +
        'task-definition.md, which must exist. The user confirms it.',
      input: z.object({}),
      run: () => handlers.change({ kind: 'register' }),
    },
    {
      name: 'set_task_status',
      description:
        'Changes the status of this session’s task with the framework’s script. The user confirms ' +
        'it. DRAFT starts an update of a deployed task. IN_DEVELOPMENT means that the user ' +
        'approves the definition. VALIDATED needs a saved validation report without failed checks.',
      input: statusInput,
      run: (input) => handlers.change({ kind: 'status', ...statusInput.parse(input) }),
    },
    {
      name: 'save_validation_report',
      description:
        'Saves the result of the Phase 3 validation checklist, for the user to read. Include ' +
        'every check, with the evidence that you found: what you ran or read, and what it ' +
        'showed. Any later change of the task’s files makes the report outdated.',
      input: reportInput,
      run: async (input) => {
        await handlers.saveReport(reportInput.parse(input).checks);
        return 'Saved. The user sees the report on the task’s page.';
      },
    },
  ];
}
