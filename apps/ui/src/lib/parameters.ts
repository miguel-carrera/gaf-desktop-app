import type { TaskParameter } from '@gaf/console-core/ipc';

const pad = (value: number) => String(value).padStart(2, '0');
const month = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
const day = (date: Date) => `${month(date)}-${pad(date.getDate())}`;

/** What a field shows when the form opens. Words such as last-month depend on that moment. */
export function initialValue(
  { type, default: initial = '' }: TaskParameter,
  now = new Date(),
): string {
  // In other fields, these are ordinary words.
  if (type !== 'date' && type !== 'month') return initial;
  const year = now.getFullYear();
  switch (initial) {
    case 'today':
      return day(now);
    case 'yesterday':
      return day(new Date(year, now.getMonth(), now.getDate() - 1));
    case 'this-month':
      return month(now);
    case 'last-month':
      return month(new Date(year, now.getMonth() - 1, 1));
    default:
      return initial;
  }
}
