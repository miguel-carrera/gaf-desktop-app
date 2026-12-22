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
  running: 'Running',
  success: 'Succeeded',
  failed: 'Failed',
  interrupted: 'Interrupted',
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
  'production-mismatch': 'Production doesn’t match the catalog',
  'status-mismatch': 'Statuses don’t match',
  'unknown-status': 'Unknown status',
  'unpublished-library': 'Uses an unpublished library',
};

/** Turns a framework value such as IN_DEVELOPMENT into "In development". */
export function valueLabel(value: string): string {
  const words = value.replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A deployed task is ACTIVE in the framework. */
export const statusLabel = (status: string): string =>
  status === 'ACTIVE' ? 'In production' : valueLabel(status);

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

/** Rounds up, so that only an empty file has 0 KB. */
export const fileSize = (bytes: number): string =>
  bytes < 1_000_000
    ? `${Math.ceil(bytes / 1000)} KB`
    : `${(bytes / 1_000_000).toLocaleString('en', { maximumFractionDigits: 1 })} MB`;

export const clockTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "Today", "Yesterday", or a date, in the user's time zone. */
export function dayLabel(iso: string, now: number): string {
  const date = new Date(iso);
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const sameYear = date.getFullYear() === today.getFullYear();
  return date.toLocaleDateString('en', {
    month: 'long',
    day: 'numeric',
    ...(!sameYear && { year: 'numeric' }),
  });
}

const count = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'}`;

export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 1) return 'Under 1 second';
  if (seconds < 60) return count(seconds, 'second');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${seconds % 60} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
