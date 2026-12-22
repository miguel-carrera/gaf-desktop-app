import path from 'node:path';
import type { NextStep, TaskDetail, TaskSummary } from '../adapter/types';
import { isFile, readText } from './files';
import { parseAllowedValues } from './registry';

/** Whether this workspace's framework knows the VALIDATED status. Older versions don't. */
export async function supportsValidated(brainPath: string): Promise<boolean> {
  const content = await readText(path.join(brainPath, 'schemas/allowed-values.md')).catch(
    () => undefined,
  );
  return parseAllowedValues(content ?? '').some(
    ({ values }) =>
      values.some(({ value }) => value === 'IN_DEVELOPMENT') &&
      values.some(({ value }) => value === 'VALIDATED'),
  );
}

interface TaskState {
  /** Parts of the definition that the user must see filled in before they approve it. */
  missingParts: string[];
  unpublishedLibraries: string[];
  validatedIsSupported: boolean;
  hasTestCopy: boolean;
}

const UPDATE_STATUSES = new Set(['DRAFT', 'APPROVED', 'IN_DEVELOPMENT', 'VALIDATED']);

/** Whether the task has an update that can be given up, so that only its live version is left. */
export async function findCancelUpdate(
  brainPath: string,
  { inCatalog, production, status }: TaskSummary,
): Promise<Pick<TaskDetail, 'cancelUpdate'>> {
  if (!inCatalog || !production || !UPDATE_STATUSES.has(status)) return {};
  if (await isFile(path.join(brainPath, 'scripts/cancel-update.js'))) return { cancelUpdate: {} };
  return {
    cancelUpdate: { blockedBy: 'The framework in this workspace can’t cancel updates yet.' },
  };
}

/** The steps that a task can take next, and what stands in their way. */
export function findNextSteps(
  task: TaskSummary,
  { missingParts, unpublishedLibraries, validatedIsSupported, hasTestCopy }: TaskState,
): { nextStep?: NextStep; otherStep?: NextStep } {
  if (!task.inCatalog) return {};
  const step = (status: NextStep['status'], ...problems: (string | false)[]): NextStep => {
    const blockedBy = problems.find((problem) => problem !== false);
    return { status, ...(blockedBy && { blockedBy }) };
  };
  const folderIsMissing =
    task.issues.some(({ code }) => code === 'missing-folder') && 'The task’s folder is missing.';
  const validatedIsMissing =
    !validatedIsSupported &&
    'The framework in this workspace doesn’t have the Validated status yet.';

  switch (task.status) {
    case 'DRAFT':
    // Approving and starting is one step here, but other tools can still set this status.
    // eslint-disable-next-line no-fallthrough
    case 'APPROVED':
      return {
        nextStep: step(
          'IN_DEVELOPMENT',
          folderIsMissing,
          missingParts.length > 0 &&
            `The definition isn’t complete yet. Still missing: ${missingParts.join(', ')}.`,
        ),
      };
    case 'IN_DEVELOPMENT':
      return { nextStep: step('VALIDATED', folderIsMissing, validatedIsMissing) };
    case 'VALIDATED':
      return {
        nextStep: step(
          'ACTIVE',
          folderIsMissing,
          // deploy-task.js always copies from this folder, whatever the catalog says.
          task.location !== `Test/${task.id}` && `The task must be in Test/${task.id}.`,
          task.issues.some(({ code }) => code === 'invalid-file' || code === 'missing-library') &&
            'Fix the task’s problems first.',
          unpublishedLibraries.length > 0 &&
            'The task uses shared libraries that aren’t published. Publish them, then change ' +
              'manifest.yaml and the task’s code to use the published version.',
        ),
        otherStep: step('VALIDATED', folderIsMissing, validatedIsMissing),
      };
    case 'ACTIVE':
      return {
        nextStep: step(
          'DRAFT',
          !hasTestCopy &&
            `There is no copy of the task in Test. Copy Production/${task.id} to Test/${task.id} first.`,
        ),
        otherStep: step('DEPRECATED', folderIsMissing),
      };
    default:
      return {};
  }
}
