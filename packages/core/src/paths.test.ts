import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveInside } from './paths';

const root = path.resolve('workspace');

describe('resolveInside', () => {
  it('resolves paths inside the root', () => {
    expect(resolveInside(root, 'Test/my-task')).toBe(path.join(root, 'Test', 'my-task'));
    expect(resolveInside(root, '.')).toBe(root);
  });

  it('allows names that only start with two dots', () => {
    expect(resolveInside(root, '..notes')).toBe(path.join(root, '..notes'));
  });

  it.each(['..', '../secret', 'Test/../../secret', path.resolve('workspace-other'), 'a\0b'])(
    'rejects %j',
    (input) => {
      expect(resolveInside(root, input)).toBeNull();
    },
  );
});
