import { expect, it } from 'vitest';
import { describeParameter, initialValue } from './parameters';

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

it('describes a parameter in one line', () => {
  const options = [
    { value: 'low', label: 'Low' },
    { value: 'empty', label: 'Out of stock' },
  ];
  const base = { name: 'x', label: 'X' };
  expect(describeParameter({ ...base, type: 'month', required: true, default: 'last-month' })).toBe(
    'X: required; starts with last month',
  );
  expect(
    describeParameter({ ...base, type: 'list', required: false, options, default: 'empty' }),
  ).toBe('X: optional; one of Low, Out of stock; starts with Out of stock');
  expect(describeParameter({ ...base, type: 'date', required: false, default: '2026-05-04' })).toBe(
    'X: optional; starts with 2026-05-04',
  );
  expect(describeParameter({ ...base, type: 'text', required: false })).toBe('X: optional');
});
