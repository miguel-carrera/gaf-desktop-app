import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { sampleWorkspace } from '../testing/sample';
import { checkWorkspace } from './check';
import { SettingsStore } from './settings';

let folder: string;
let file: string;

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'gaf-settings-'));
  file = path.join(folder, 'settings.json');
});
afterEach(() => rm(folder, { recursive: true }));

it('accepts the sample and explains what other folders are missing', async () => {
  expect(await checkWorkspace(sampleWorkspace)).toEqual([]);
  expect(await checkWorkspace({ brainPath: folder, libraryPath: folder })).toHaveLength(4);
  expect(
    await checkWorkspace({ brainPath: path.join(folder, 'no'), libraryPath: 'relative' }),
  ).toHaveLength(2);
});

it('remembers several workspaces and the active one', async () => {
  const store = await SettingsStore.open(file);
  expect(store.activeWorkspace).toBeUndefined();
  const first = await store.addWorkspace({ name: 'Shop', ...sampleWorkspace });
  await expect(store.addWorkspace({ name: 'Again', ...sampleWorkspace })).rejects.toThrow(
    'already been added',
  );
  await expect(
    store.addWorkspace({ name: 'Bad', brainPath: folder, libraryPath: folder }),
  ).rejects.toThrow('has no');

  const saved = JSON.parse(await readFile(file, 'utf8')) as { workspaces: object[] };
  const second = { ...first, id: 'second', name: 'Second' };
  await writeFile(file, JSON.stringify({ ...saved, workspaces: [first, second] }));

  const reopened = await SettingsStore.open(file);
  expect(reopened.activeWorkspace).toEqual(first);
  await reopened.activateWorkspace('second');
  await reopened.setNodePath('/node');
  await reopened.removeWorkspace('second');
  await expect(reopened.activateWorkspace('second')).rejects.toThrow('not found');

  const last = await SettingsStore.open(file);
  expect(last.settings).toEqual({
    workspaces: [first],
    activeWorkspaceId: first.id,
    nodePath: '/node',
  });
});

it('keeps an unreadable settings file aside', async () => {
  await writeFile(file, '{broken');
  expect((await SettingsStore.open(file)).settings.workspaces).toEqual([]);
  expect(await readFile(`${file}.invalid`, 'utf8')).toBe('{broken');
});
