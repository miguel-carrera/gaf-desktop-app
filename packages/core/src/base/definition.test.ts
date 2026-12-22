import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { findMissingParts } from './definition';

const sample = path.resolve(import.meta.dirname, '../../../../sample-workspace');
const read = (file: string) => readFile(path.join(sample, file), 'utf8');

it('finds every required part missing in the empty template', async () => {
  const template = await read('gaf-core-knowledge/templates/task-definition-template.md');
  // The template's output format is a complete example.
  expect(findMissingParts(template)).toHaveLength(10);
  expect(findMissingParts('')).toHaveLength(11);
});

it('finds what is still to do, but only in required parts', async () => {
  const digest = await read(
    'gaf-automations-library/Test/customer-feedback-digest/task-definition.md',
  );
  expect(digest).toContain('**DATA_INTEGRITY_CHECK**: TODO');
  expect(findMissingParts(digest)).toEqual(['Output format']);
});

it('accepts a complete definition, with lists, brackets, and "none"', async () => {
  const renamer = await read(
    'gaf-automations-library/Test/invoice-file-renamer/task-definition.md',
  );
  expect(findMissingParts(renamer)).toEqual([]);
  expect(findMissingParts(renamer.replace(/\n/g, '\r\n'))).toEqual([]);
  const constraint = '- Do not delete or overwrite an original invoice';
  expect(renamer).toContain(constraint);
  expect(findMissingParts(renamer.replace(constraint, '- none'))).toEqual([]);
  expect(findMissingParts(renamer.replace(constraint, ''))).toEqual(['Constraints']);
  expect(findMissingParts(renamer.replace('2. BUILD', '2. TODO: BUILD'))).toEqual(['Steps']);
});
