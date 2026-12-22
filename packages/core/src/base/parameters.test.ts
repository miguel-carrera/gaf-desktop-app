import { describe, expect, it } from 'vitest';
import { checkValues, parseParameters } from './parameters';

const manifest = `
task_id: close
parameters:
  - name: task
    type: list
    options: [salaries, { value: vat, label: VAT return }]
    default: salaries
    required: true
  - { name: period, label: Month, type: month, format: MM-YYYY, default: last-month, required: true }
  - { name: from, type: date, help: "Empty: the last 30 days" }
  - { name: limit, type: number, default: 10 }
  - name: note
`;

describe('parseParameters', () => {
  it('reads every kind of parameter, and fills in what is left out', () => {
    expect(parseParameters(manifest)).toEqual([
      {
        name: 'task',
        label: 'task',
        type: 'list',
        required: true,
        default: 'salaries',
        options: [
          { value: 'salaries', label: 'salaries' },
          { value: 'vat', label: 'VAT return' },
        ],
      },
      {
        name: 'period',
        label: 'Month',
        type: 'month',
        required: true,
        default: 'last-month',
        format: 'MM-YYYY',
      },
      {
        name: 'from',
        label: 'from',
        type: 'date',
        required: false,
        help: 'Empty: the last 30 days',
      },
      { name: 'limit', label: 'limit', type: 'number', required: false, default: '10' },
      { name: 'note', label: 'note', type: 'text', required: false },
    ]);
  });

  it.each(['', 'task_id: x', 'parameters:', 'parameters: []', 'broken: [', '# parameters: x'])(
    'finds none in: %s',
    (content) => expect(parseParameters(content)).toEqual([]),
  );

  it.each([
    ['{ name: "--x" }', 'start with a letter'],
    ['{ name: "a b" }', 'Use letters'],
    ['{ type: text }', 'name'],
    ['{ name: a, type: file }', 'type'],
    ['{ name: a, type: list }', 'needs options'],
    ['{ name: a, options: [x] }', 'Only a list'],
    ['{ name: a, type: list, options: [x], default: y }', 'one of the options'],
    ['{ name: a, type: month, default: today }', 'Enter a month'],
    ['{ name: a, type: date, default: 2026-02-30 }', 'Enter a date'],
    ['{ name: a, type: month, format: MM }', 'YYYY and MM'],
    ['{ name: a, type: month, format: DD-MM-YYYY }', 'YYYY and MM'],
    ['{ name: a, format: YYYY }', 'Only a date'],
    ['{ name: a }, { name: a }', 'same name'],
  ])('refuses %s', (parameter, message) => {
    expect(() => parseParameters(`parameters: [${parameter}]`)).toThrow(message);
  });

  it('doesn’t hide parameters behind another mistake in the file', () => {
    expect(() => parseParameters('parameters:\n  - name: a\nbroken: [')).toThrow();
  });
});

describe('checkValues', () => {
  const parameters = parseParameters(manifest);
  const required = { task: 'vat', period: '2026-08' };

  it('returns what the task receives, without the empty values', () => {
    expect(checkValues(parameters, { ...required, from: '', note: ' a "b" $c ' })).toEqual([
      { name: 'task', label: 'task', value: 'vat', text: 'VAT return' },
      { name: 'period', label: 'Month', value: '08-2026' },
      { name: 'note', label: 'note', value: 'a "b" $c' },
    ]);
  });

  it.each([
    [{ task: 'vat' }, 'Month is missing'],
    [{ ...required, period: '08-2026' }, 'Enter a month'],
    [{ ...required, period: '2026-13' }, 'Enter a month'],
    [{ ...required, from: '2026-02-30' }, 'Enter a date'],
    [{ ...required, limit: '1e3' }, 'Enter a number'],
    [{ ...required, task: 'other' }, 'one of the options'],
    [{ ...required, note: '--task' }, 'can’t start with'],
    [{ ...required, note: 'a\nb' }, 'can’t be used'],
    [{ ...required, extra: 'x' }, 'have changed'],
  ])('refuses %o', (values, message) => {
    expect(() => checkValues(parameters, values)).toThrow(message);
  });

  it('needs nothing for a task without parameters', () => {
    expect(checkValues([], {})).toEqual([]);
  });
});
