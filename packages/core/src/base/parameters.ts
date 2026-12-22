import { parse } from 'yaml';
import { z } from 'zod';
import type { RunParameter, TaskParameter } from '../adapter/types';
import { text } from './catalog';

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_LENGTH = 1000;

const isDate = (value: string): boolean => {
  if (!DATE.test(value)) return false;
  // JavaScript turns February 30 into March 2.
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

/** Defaults that depend on the day on which the form is opened. */
const RELATIVE = { date: ['today', 'yesterday'], month: ['this-month', 'last-month'] };

const optionSchema = z.union([
  text.transform((value) => ({ value, label: value })),
  z
    .object({ value: text, label: text.nullish() })
    .transform(({ value, label }) => ({ value, label: label ?? value })),
]);

/** Each part exactly once, such as MM-YYYY. */
function isFormat(format: string, parts: string[]): boolean {
  const rest = parts.reduce(
    (left, part) => (left.split(part).length === 2 ? left.replace(part, '') : 'invalid'),
    format,
  );
  return /^[-/._ ]*$/.test(rest);
}

const parameterSchema = z
  .object({
    // It becomes the name of a command-line option.
    name: text.refine(
      (value) => /^[a-z][\w-]*$/i.test(value),
      'Use letters, digits, "-", and "_", and start with a letter',
    ),
    label: text.nullish(),
    type: z.enum(['text', 'number', 'date', 'month', 'list']).default('text'),
    required: z.boolean().default(false),
    default: text.nullish(),
    format: text.nullish(),
    options: z.array(optionSchema).nullish(),
    help: text.nullish(),
  })
  .transform(({ label, default: initial, format, options, help, ...parameter }, context) => {
    const { name, type } = parameter;
    const fail = (message: string) => context.addIssue({ code: 'custom', message });
    const result: TaskParameter = {
      ...parameter,
      label: label ?? name,
      ...(initial && { default: initial }),
      ...(format && { format }),
      ...(options?.length && { options }),
      ...(help && { help }),
    };
    if (type === 'list' && !result.options) fail('A list needs options');
    if (type !== 'list' && result.options) fail('Only a list can have options');
    if (format) {
      if (type !== 'date' && type !== 'month') fail('Only a date or a month can have a format');
      else if (!isFormat(format, type === 'date' ? ['YYYY', 'MM', 'DD'] : ['YYYY', 'MM'])) {
        fail(`Write the format with ${type === 'date' ? 'YYYY, MM, and DD' : 'YYYY and MM'}`);
      }
    }
    const isRelative =
      (type === 'date' || type === 'month') && RELATIVE[type].includes(initial ?? '');
    const problem = initial && !isRelative && findProblem(result, initial);
    if (problem) fail(`The default isn't valid: ${problem}`);
    return result;
  });

export const parametersSchema = z
  .array(parameterSchema)
  .nullish()
  .transform((value) => value ?? [])
  .refine(
    (parameters) => new Set(parameters.map(({ name }) => name)).size === parameters.length,
    'Two parameters have the same name',
  );

/** Why a value can't be used, or undefined if it can. */
function findProblem({ type, options }: TaskParameter, value: string): string | undefined {
  if (value.length > MAX_LENGTH) return 'It’s too long.';
  // A line break or another control character can't be typed in the form.
  if (/\p{Cc}/u.test(value)) return 'It has characters that can’t be used.';
  switch (type) {
    case 'number':
      return /^-?\d+(\.\d+)?$/.test(value) ? undefined : 'Enter a number.';
    case 'date':
      return isDate(value) ? undefined : 'Enter a date.';
    case 'month':
      return MONTH.test(value) ? undefined : 'Enter a month.';
    case 'list':
      return options?.some((option) => option.value === value)
        ? undefined
        : 'Choose one of the options.';
    case 'text':
      // The task would read it as another option.
      return value.startsWith('--') ? 'It can’t start with "--".' : undefined;
  }
}

/** The parameters in a manifest. Throws if they can't be read, so that a run never misses them. */
export function parseParameters(manifest: string): TaskParameter[] {
  let content: unknown;
  try {
    content = parse(manifest);
  } catch (error) {
    // A manifest that doesn't mention parameters never stopped a task from running.
    if (!/^\s*["']?parameters["']?\s*:/m.test(manifest)) return [];
    throw error;
  }
  const result = z.object({ parameters: parametersSchema }).safeParse(content ?? {});
  if (!result.success) throw new Error(z.prettifyError(result.error));
  return result.data.parameters;
}

/** Writes a date or a month the way the task expects it. */
function format(parameter: TaskParameter, value: string): string {
  if (!parameter.format) return value;
  const [year = '', month = '', day = ''] = value.split('-');
  return parameter.format.replace('YYYY', year).replace('MM', month).replace('DD', day);
}

/**
 * Checks what the user entered, and returns what the task receives. An empty value is left out.
 * Throws if something is missing or wrong.
 */
export function checkValues(
  parameters: TaskParameter[],
  values: Record<string, string>,
): RunParameter[] {
  const known = new Set(parameters.map(({ name }) => name));
  if (Object.keys(values).some((name) => !known.has(name))) {
    throw new Error('The parameters of this task have changed. Check them, and start again.');
  }
  return parameters.flatMap((parameter) => {
    const { name, label, required } = parameter;
    const value = (Object.hasOwn(values, name) ? values[name] : undefined)?.trim() ?? '';
    if (!value) {
      if (required) throw new Error(`${label} is missing.`);
      return [];
    }
    const problem = findProblem(parameter, value);
    if (problem) throw new Error(`${label}: ${problem}`);
    const text = parameter.options?.find((option) => option.value === value)?.label;
    return [
      { name, label, value: format(parameter, value), ...(text && text !== value && { text }) },
    ];
  });
}
