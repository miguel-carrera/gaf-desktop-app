import type { IssueCode, RunStatus } from '@gaf/console-core/ipc';

/** Lifecycle statuses, in order. */
export const LIFECYCLE = [
  'DRAFT',
  'APPROVED',
  'IN_DEVELOPMENT',
  'VALIDATED',
  'ACTIVE',
  'DEPRECATED',
];

export const RUN_STATUS_LABELS: Record<RunStatus, string> = {
  success: 'Succeeded',
  failed: 'Failed',
  unconfirmed: 'Unconfirmed',
  'possibly-interrupted': 'Possibly interrupted',
};

export const ISSUE_LABELS: Record<IssueCode, string> = {
  'invalid-catalog-entry': 'Invalid catalog entry',
  'invalid-file': 'File can’t be read',
  'invalid-log': 'Run log can’t be read',
  'missing-file': 'File is missing',
  'missing-folder': 'Folder is missing',
  'missing-library': 'Shared library is missing',
  'not-in-catalog': 'Not in the catalog',
  'status-mismatch': 'Statuses don’t match',
  'unknown-status': 'Unknown status',
  'unpublished-library': 'Uses an unpublished library',
};

/** Turns a framework value such as IN_DEVELOPMENT into "In development". */
export function valueLabel(value: string): string {
  const words = value.replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function timeAgo(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 24 * 60) return relative.format(-Math.floor(minutes / 60), 'hour');
  return relative.format(-Math.floor(minutes / (24 * 60)), 'day');
}

export const fullTime = (iso: string): string =>
  new Date(iso).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });

export function successRate({ success, failed }: { success: number; failed: number }) {
  const total = success + failed;
  return total === 0 ? undefined : `${Math.round((success / total) * 100)}%`;
}

/** Removes the prefix that Electron adds to errors from the main process. */
export const errorText = (error: Error): string =>
  error.message.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '');
