import { expect, it } from 'vitest';
import { diffLines, onlyChanges } from './diff';

const show = (before: string, after: string) =>
  diffLines(before, after).map(
    ({ kind, text }) => ({ same: ' ', added: '+', removed: '-' })[kind] + text,
  );

it('shows changed, added, and removed lines in order', () => {
  expect(show('a\nb\nc', 'a\nB\nc\nd')).toEqual([' a', '-b', '+B', ' c', '+d']);
  expect(show('a\r\nb', 'a\nb')).toEqual([' a', ' b']);
  expect(show('', 'new')).toEqual(['+new']);
  expect(show('old', '')).toEqual(['-old']);
});

it('leaves out lines far from a change, but never a change', () => {
  const lines = diffLines('1\n2\n3\n4\n5\n6', '1\n2\n3\n4\n5\nsix');
  const shown = onlyChanges(lines).map((line) => (typeof line === 'number' ? line : line.text));
  expect(shown).toEqual([3, '4', '5', '6', 'six']);
});
