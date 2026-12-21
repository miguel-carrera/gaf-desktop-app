import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from './index';

let folder: string;
let file: string;

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'gaf-config-'));
  file = path.join(folder, 'config.json');
});

afterEach(() => rm(folder, { recursive: true }));

describe('loadConfig', () => {
  it('creates a read-only config when there is none', async () => {
    const nested = path.join(folder, 'new', 'config.json');
    expect(await loadConfig(nested)).toEqual({ mode: 'readonly', file: nested });
    expect(JSON.parse(await readFile(nested, 'utf8'))).toEqual({ mode: 'readonly' });
  });

  it.each(['readonly', 'developer'] as const)('reads %s mode', async (mode) => {
    await writeFile(file, JSON.stringify({ mode }));
    expect(await loadConfig(file)).toEqual({ mode, file });
  });

  it('accepts a byte order mark', async () => {
    await writeFile(file, '\uFEFF{"mode":"developer"}');
    expect((await loadConfig(file)).mode).toBe('developer');
  });

  it.each([
    ['broken JSON', '{"mode": "developer"'],
    ['an unknown mode', '{"mode": "admin"}'],
    ['a missing mode', '{}'],
    ['a misspelled setting', '{"mode": "developer", "mdoe": "developer"}'],
    ['an empty file', ''],
  ])('falls back to read-only and keeps the file for %s', async (_name, text) => {
    await writeFile(file, text);
    const config = await loadConfig(file);
    expect(config.mode).toBe('readonly');
    expect(config.problem).toBeTruthy();
    expect(await readFile(file, 'utf8')).toBe(text);
  });

  it('reports a path that is not a file', async () => {
    const config = await loadConfig(folder);
    expect(config.mode).toBe('readonly');
    expect(config.problem).toBeTruthy();
  });
});
