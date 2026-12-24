import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { copyInto, findExisting, openDataFolder, readDataPaths, readTaskData } from './task-data';

let brain: string;
let library: string;
let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'gaf-data-'));
  brain = path.join(folder, 'brain');
  library = path.join(folder, 'library');
  await mkdir(brain);
  await mkdir(library);
});
afterEach(() => rm(folder, { recursive: true, maxRetries: 5 }));

const configure = (content: string) => writeFile(path.join(brain, 'project-config.yaml'), content);
const FRAMEWORK =
  'local_filesystem:\n' +
  '  inputs_path: "work/{env}/input/{task_folder}"\n' +
  '  outputs_path: "work/{env}/output/{task_folder}"\n';
const write = async (file: string, content = 'x') => {
  const target = path.join(library, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content);
};
const read = (id: string) => readDataPaths(brain, library, id);
const openFolder = (id: string, at: string, kind: 'input' | 'output' = 'input') =>
  openDataFolder(brain, library, id, 'test', kind, at);

it('uses the folders of the workspace', async () => {
  await configure(FRAMEWORK);
  expect(await read('summarize-sales')).toEqual({
    test: {
      input: ['work/Test/input/SummarizeSales'],
      output: ['work/Test/output/SummarizeSales'],
    },
    production: {
      input: ['work/Production/input/SummarizeSales'],
      output: ['work/Production/output/SummarizeSales'],
    },
  });
  await configure(
    'local_filesystem:\n  inputs_path: "data/{env}/{task_id}/"\n  env_values: { test: T }\n',
  );
  expect(await read('a-task')).toEqual({
    test: { input: ['data/T/a-task'] },
    production: { input: ['data/Production/a-task'] },
  });
});

it('defines nothing if nobody did', async () => {
  expect(await read('a')).toEqual({ test: {}, production: {} });
  await configure('automation_runtime: nodejs\n');
  expect(await read('a')).toEqual({ test: {}, production: {} });
  expect((await readTaskData(brain, library, 'a')).test).toEqual({
    input: { folders: [] },
    output: { folders: [] },
  });
  await expect(openFolder('a', 'work/Test/input/A')).rejects.toThrow('isn’t a folder of the task');
});

it('lets a task define its own folders, separately for each version', async () => {
  await configure(FRAMEWORK);
  await write(
    'Test/a/manifest.yaml',
    'local_files:\n  input: [imports/x, imports/y/]\n  output: none\n',
  );
  const own = { input: ['imports/x', 'imports/y'], output: 'none' };
  // Until it's deployed, production will follow the copy in Test.
  expect(await read('a')).toEqual({ test: own, production: own });
  await write('Production/a/manifest.yaml', 'local_files: { input: old }\n');
  expect(await read('a')).toEqual({
    test: own,
    production: { input: ['old'], output: ['work/Production/output/A'] },
  });
  // Another problem in the manifest doesn't matter here.
  await write('Test/a/manifest.yaml', 'parameters: [\n');
  expect((await read('a')).test.input).toEqual(['work/Test/input/A']);
});

it.each([
  '../elsewhere',
  '.',
  '/tmp/x',
  'work/../Production/a',
  'work//a',
  'C:/x',
  'a\\\\b',
  'Production/a',
  'test/a',
  'shared/clients',
  'logs',
  '.git',
  '{env}/a',
  '{client_id}',
  'work/{Client Id}',
  'work/{',
])('refuses the folder %s', async (place) => {
  await configure(`local_filesystem: { inputs_path: "${place}" }`);
  await expect(read('a')).rejects.toThrow('project-config.yaml');
  await configure(FRAMEWORK);
  await write('Test/a/manifest.yaml', `local_files: { input: ["${place}"] }\n`);
  await expect(read('a')).rejects.toThrow('Test/a/manifest.yaml');
});

it('finds the folders of each client, and their subfolders', async () => {
  await write(
    'Test/stock-forecast/manifest.yaml',
    'local_files: { output: "work/{env}/{client_id}/{task_id}" }',
  );
  await write('work/Test/MB/stock-forecast/analysis/1.txt');
  await write('work/Test/MB/stock-forecast/result.csv');
  await write('work/Test/MD/stock-forecast/result.csv');
  await write('work/Test/MD/other/no.csv');
  await write('work/Test/input/Stock-Forecast/no.csv');
  await write('work/Test/.cache/stock-forecast/no.csv');
  const { output } = (await readTaskData(brain, library, 'stock-forecast')).test;
  expect(output.patterns).toEqual(['work/Test/{client_id}/stock-forecast']);
  expect(output.folders.map((found) => [found.path, found.files.map(({ name }) => name)])).toEqual([
    ['work/Test/MB/stock-forecast', ['result.csv']],
    ['work/Test/MB/stock-forecast/analysis', ['1.txt']],
    ['work/Test/MD/stock-forecast', ['result.csv']],
  ]);

  // A new client is fine, but only as one folder name.
  await openFolder('stock-forecast', 'work/Test/New client/stock-forecast', 'output');
  for (const client of ['..', '.x', 'a/b', '', 'a\\b', '{client_id}', 'a.', 'a:b']) {
    await expect(
      openFolder('stock-forecast', `work/Test/${client}/stock-forecast`, 'output'),
    ).rejects.toThrow('isn’t a folder of the task');
  }
});

it('never follows a link to the code of a task', async () => {
  await write('Test/a/manifest.yaml', 'local_files: { input: "work/{client_id}/in" }');
  await write('Production/a/run.js');
  await mkdir(path.join(library, 'work'));
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(path.join(library, 'Production'), path.join(library, 'work/bad'), type);
  await symlink(folder, path.join(library, 'work/out'), type);
  await expect(openFolder('a', 'work/bad/in')).rejects.toThrow('leads to a place');
  await expect(openFolder('a', 'work/out/in')).rejects.toThrow('leads to a place');
});

it('copies files into a new folder and lists them', async () => {
  await configure(FRAMEWORK);
  const source = path.join(folder, 'sales.csv');
  await writeFile(source, 'new');
  const target = await openFolder('summarize-sales', 'work/Test/input/SummarizeSales');
  expect(await findExisting(target, [source])).toEqual([]);
  expect(await copyInto(target, [source], false)).toEqual(['sales.csv']);
  await writeFile(path.join(target, '.DS_Store'), '');

  const data = await readTaskData(brain, library, 'summarize-sales');
  expect(data.test.input.folders).toMatchObject([
    { path: 'work/Test/input/SummarizeSales', files: [{ name: 'sales.csv', size: 3 }] },
  ]);
  // It doesn't exist yet, but files can be added to it.
  expect(data.production.input.folders).toEqual([
    { path: 'work/Production/input/SummarizeSales', files: [], hiddenFiles: 0 },
  ]);
  expect(await readFile(source, 'utf8')).toBe('new');
});

it('replaces a file only if it’s allowed', async () => {
  const source = path.join(folder, 'sales.csv');
  await writeFile(source, 'new');
  const target = path.join(library, 'data');
  await mkdir(target);
  const existing = path.join(target, 'sales.csv');
  await writeFile(existing, 'old');
  expect(await findExisting(target, [source])).toEqual(['sales.csv']);
  await expect(copyInto(target, [source], false)).rejects.toThrow('EEXIST');
  expect(await readFile(existing, 'utf8')).toBe('old');
  await copyInto(target, [source], true);
  expect(await readFile(existing, 'utf8')).toBe('new');
  await copyInto(target, [existing], true);
  expect(await readFile(existing, 'utf8')).toBe('new');
});
