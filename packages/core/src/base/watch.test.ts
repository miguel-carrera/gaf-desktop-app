import path from 'node:path';
import { expect, it } from 'vitest';
import { classifyChange } from './watch';

const at = (...parts: string[]) => path.resolve('workspace', ...parts);
const kinds = (file: string) => classifyChange(file, [at('logs')], [at('schemas')]);

it('sorts changed files by the data they belong to', () => {
  expect(kinds(at('logs', 'Test', 'run.json'))).toEqual(['runs', 'tasks']);
  expect(kinds(at('schemas', 'allowed-values.md'))).toEqual(['registry']);
  expect(kinds(at('Test', 'my-task', 'manifest.yaml'))).toEqual(['tasks']);
  expect(kinds(at('logs-archive', 'run.json'))).toEqual(['tasks']);
});
