export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/** Leaves out unchanged lines that aren't near a change. A gap is a number of left-out lines. */
export function onlyChanges(lines: DiffLine[], context = 2): (DiffLine | number)[] {
  const result: (DiffLine | number)[] = [];
  lines.forEach((line, index) => {
    const nearby = lines.slice(Math.max(0, index - context), index + context + 1);
    if (nearby.some(({ kind }) => kind !== 'same')) return result.push(line);
    const last = result.at(-1);
    if (typeof last === 'number') result[result.length - 1] = last + 1;
    else result.push(1);
    return undefined;
  });
  return result;
}

/** Compares two texts line by line, keeping as many lines as possible. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before === '' ? [] : before.split(/\r?\n/);
  const b = after === '' ? [] : after.split(/\r?\n/);
  // kept[i][j] is how many lines a.slice(i) and b.slice(j) can have in common, in order.
  const kept = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  const at = (i: number, j: number) => kept[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const count = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
      kept[i]?.fill(count, j, j + 1);
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ kind: 'same', text: a[i++] ?? '' });
      j++;
    } else if (i < a.length && (j >= b.length || at(i + 1, j) >= at(i, j + 1))) {
      lines.push({ kind: 'removed', text: a[i++] ?? '' });
    } else {
      lines.push({ kind: 'added', text: b[j++] ?? '' });
    }
  }
  return lines;
}
