import { expect, it } from 'vitest';
import { initialValue } from './parameters';

const newYear = new Date(2027, 0, 1, 0, 30);

it.each([
  ['date', 'today', '2027-01-01'],
  ['date', 'yesterday', '2026-12-31'],
  ['date', '2026-05-04', '2026-05-04'],
  ['month', 'this-month', '2027-01'],
  ['month', 'last-month', '2026-12'],
  ['text', 'today', 'today'],
] as const)('starts a %s with %s as %s', (type, initial, value) => {
  const parameter = { name: 'x', label: 'X', type, required: false, default: initial };
  expect(initialValue(parameter, newYear)).toBe(value);
});

it('goes back from the last day of a long month to the month before', () => {
  const parameter = { name: 'x', label: 'X', type: 'month', required: false } as const;
  expect(initialValue({ ...parameter, default: 'last-month' }, new Date(2026, 2, 31))).toBe(
    '2026-02',
  );
  expect(initialValue(parameter)).toBe('');
});
