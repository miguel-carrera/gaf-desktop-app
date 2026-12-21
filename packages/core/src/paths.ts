import path from 'node:path';

/**
 * Resolves `relativePath` against `root`, or returns null if the result would be outside `root`.
 * This compares paths only; it does not follow symbolic links.
 */
export function resolveInside(root: string, relativePath: string): string | null {
  if (relativePath.includes('\0')) return null;
  const base = path.resolve(root);
  const target = path.resolve(base, relativePath);
  const fromBase = path.relative(base, target);
  const escapes =
    fromBase === '..' || fromBase.startsWith(`..${path.sep}`) || path.isAbsolute(fromBase);
  return escapes ? null : target;
}
