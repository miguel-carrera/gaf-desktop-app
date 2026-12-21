import path from 'node:path';
import type { NextStep, TaskSummary } from '../adapter/types';
import { readText } from './files';
import { parseAllowedValues } from './registry';

const NEXT_STATUS: Record<string, NextStep['status']> = {
  DRAFT: 'APPROVED',
  APPROVED: 'IN_DEVELOPMENT',
  IN_DEVELOPMENT: 'VALIDATED',
  VALIDATED: 'ACTIVE',
  ACTIVE: 'DEPRECATED',
};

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

/** The step that a task can take next, and what stands in its way. */
export function findNextStep(
  task: TaskSummary,
  unpublishedLibraries: string[],
  validatedIsSupported: boolean,
): NextStep | undefined {
  const status = NEXT_STATUS[task.status];
  if (!task.inCatalog || !status) return undefined;

  const blockedBy = () => {
    if (task.issues.some(({ code }) => code === 'missing-folder')) {
      return 'The task’s folder is missing.';
    }
    if (status === 'VALIDATED' && !validatedIsSupported) {
      return 'The framework in this workspace doesn’t have the Validated status yet.';
    }
    if (status !== 'ACTIVE') return undefined;
    // deploy-task.js always copies from this folder, whatever the catalog says.
    if (task.location !== `Test/${task.id}`) return `The task must be in Test/${task.id}.`;
    if (task.issues.some(({ code }) => code === 'invalid-file' || code === 'missing-library')) {
      return 'Fix the task’s problems first.';
    }
    if (unpublishedLibraries.length > 0) {
      return (
        'The task uses shared libraries that aren’t published. Publish them, then change ' +
        'manifest.yaml and the task’s code to use the published version.'
      );
    }
    return undefined;
  };
  const reason = blockedBy();
  return { status, ...(reason && { blockedBy: reason }) };
}
