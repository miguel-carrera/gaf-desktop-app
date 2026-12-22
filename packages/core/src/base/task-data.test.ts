import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

it('uses the framework’s folders if the workspace doesn’t say otherwise', async () => {
  const expected = {
    test: { input: 'work/Test/input/SummarizeSales', output: 'work/Test/output/SummarizeSales' },
    production: {
      input: 'work/Production/input/SummarizeSales',
      output: 'work/Production/output/SummarizeSales',
    },
  };
  expect(await readDataPaths(brain, 'summarize-sales')).toEqual(expected);
  await configure('not: [valid');
  expect(await readDataPaths(brain, 'summarize-sales')).toEqual(expected);
});

it('follows the workspace’s configuration', async () => {
  await configure(
    'local_filesystem:\n  inputs_path: "data/{env}/{task_folder}/in/"\n  env_values: { test: T }\n',
  );
  const { test, production } = await readDataPaths(brain, 'a-task');
  expect(test).toEqual({ input: 'data/T/ATask/in/', output: 'work/T/output/ATask' });
  expect(production.input).toBe('data/Production/ATask/in/');
});

it('never uses a folder outside the library', async () => {
  for (const place of ['../elsewhere', '.', '/tmp/x']) {
    await configure(`local_filesystem: { inputs_path: "${place}" }`);
    await expect(readTaskData(brain, library, 'a')).rejects.toThrow('can’t be used');
    await expect(openDataFolder(brain, library, 'a', 'test', 'input')).rejects.toThrow(
      'can’t be used',
    );
  }
});

it('copies files into a new folder and lists them', async () => {
  const source = path.join(folder, 'sales.csv');
  await writeFile(source, 'new');
  const target = await openDataFolder(brain, library, 'summarize-sales', 'test', 'input');
  expect(await findExisting(target, [source])).toEqual([]);
  expect(await copyInto(target, [source], false)).toEqual(['sales.csv']);
  await writeFile(path.join(target, '.DS_Store'), '');

  const data = await readTaskData(brain, library, 'summarize-sales');
  expect(data.test.input).toMatchObject({
    path: 'work/Test/input/SummarizeSales',
    files: [{ name: 'sales.csv', size: 3 }],
  });
  expect(data.test.output.files).toEqual([]);
  expect(data.production.input.files).toEqual([]);
  expect(await readFile(source, 'utf8')).toBe('new');
});

it('replaces a file only if it’s allowed', async () => {
  const source = path.join(folder, 'sales.csv');
  await writeFile(source, 'new');
  const target = await openDataFolder(brain, library, 'a', 'production', 'input');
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
