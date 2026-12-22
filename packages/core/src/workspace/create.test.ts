import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createWorkspace, folderName } from './create';

const SAMPLE = path.resolve(import.meta.dirname, '../../../../sample-workspace');
let folder: string;
let templates: string;
let parentPath: string;
let urls: string[];

/** Answers like GitHub, with archives of the folders in `templates`. */
const fakeFetch = (url: string): Promise<Response> => {
  urls.push(url);
  const name = /miguel-carrera\/([\w-]+)\/tar\.gz\/refs\/heads\/main$/.exec(url)?.[1] ?? '';
  if (!existsSync(path.join(templates, name))) {
    return Promise.resolve(new Response('', { status: 404 }));
  }
  const archive = `${name}.tar.gz`;
  execFileSync('tar', ['-czf', archive, name], { cwd: templates });
  return readFile(path.join(templates, archive)).then((data) => new Response(data));
};
/** Without npm next to it, so that nothing is installed from the internet. */
const options = () => ({ nodePath: path.join(folder, 'node'), fetch: fakeFetch });

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'gaf-create-'));
  templates = path.join(folder, 'templates');
  parentPath = path.join(folder, 'My documents');
  urls = [];
  await mkdir(parentPath);
  await cp(path.join(SAMPLE, 'gaf-core-knowledge'), path.join(templates, 'gaf-core-knowledge'), {
    recursive: true,
  });
  const library = path.join(templates, 'gaf-automations-library');
  for (const name of ['Test', 'Production']) {
    await mkdir(path.join(library, name), { recursive: true });
    await writeFile(path.join(library, name, '.gitkeep'), '');
  }
  for (const name of ['log-writer', 'log-writer_v1.0.0', 'shop']) {
    await mkdir(path.join(library, 'shared/clients', name), { recursive: true });
    await writeFile(path.join(library, 'shared/clients', name, 'config.example.json'), '{"a":1}');
  }
});
afterEach(() => rm(folder, { recursive: true, maxRetries: 5 }));

it.each([
  ['My shop', 'my-shop'],
  ['  Café & Co. ', 'cafe-co'],
  ['../../etc', 'etc'],
  ['日本', ''],
])('names the folder of "%s"', (name, expected) => {
  expect(folderName(name)).toBe(expected);
});

it('creates a workspace from the framework’s repositories', async () => {
  const workspace = await createWorkspace({ name: ' My shop ', parentPath }, options());
  const root = path.join(parentPath, 'my-shop');
  expect(workspace).toEqual({
    name: 'My shop',
    brainPath: path.join(root, 'my-shop-core-knowledge'),
    libraryPath: path.join(root, 'my-shop-automations-library'),
  });
  expect(urls).toHaveLength(2);
  expect(await readdir(parentPath)).toEqual(['my-shop']);
  expect(await readdir(root)).toHaveLength(2);

  const { brainPath, libraryPath } = workspace;
  expect(await readFile(path.join(brainPath, 'project-config.yaml'), 'utf8')).toMatch(
    /^automations_library_dir: my-shop-automations-library$/m,
  );
  const inLibrary = (file: string) => existsSync(path.join(libraryPath, file));
  expect(inLibrary('logs/Test')).toBe(true);
  expect(inLibrary('shared/clients/log-writer/config.json')).toBe(true);
  expect(inLibrary('shared/clients/log-writer_v1.0.0/config.json')).toBe(true);
  // Only the user fills in files with keys.
  expect(inLibrary('shared/clients/shop/config.json')).toBe(false);
  expect(JSON.parse(await readFile(path.join(libraryPath, 'package.json'), 'utf8'))).toMatchObject({
    name: 'my-shop-automations-library',
    type: 'module',
  });
});

it('never uses a folder that already exists', async () => {
  const existing = path.join(parentPath, 'my-shop');
  await mkdir(existing);
  await writeFile(path.join(existing, 'mine.txt'), 'mine');
  await expect(createWorkspace({ name: 'My shop', parentPath }, options())).rejects.toThrow(
    'already exists',
  );
  expect(urls).toEqual([]);
  expect(await readdir(existing)).toEqual(['mine.txt']);
});

it('refuses a name or a place that can’t be used', async () => {
  await expect(createWorkspace({ name: '!!', parentPath }, options())).rejects.toThrow('name');
  const missing = path.join(folder, 'missing');
  await expect(createWorkspace({ name: 'Shop', parentPath: missing }, options())).rejects.toThrow(
    'doesn’t exist',
  );
});

it('leaves nothing behind if the download fails', async () => {
  await rm(path.join(templates, 'gaf-automations-library'), { recursive: true });
  await expect(createWorkspace({ name: 'Shop', parentPath }, options())).rejects.toThrow(
    /couldn’t be downloaded[^]*gaf-automations-library: GitHub answered with 404/,
  );
  expect(await readdir(parentPath)).toEqual([]);

  const offline = () => Promise.reject(new Error('offline'));
  await expect(
    createWorkspace({ name: 'Shop', parentPath }, { ...options(), fetch: offline }),
  ).rejects.toThrow('internet connection');
  const damaged = () => Promise.resolve(new Response('not an archive'));
  await expect(
    createWorkspace({ name: 'Shop', parentPath }, { ...options(), fetch: damaged }),
  ).rejects.toThrow('damaged');
  expect(await readdir(parentPath)).toEqual([]);
});

it.skipIf(process.platform === 'win32')('refuses a template with a link', async () => {
  await symlink('/etc', path.join(templates, 'gaf-core-knowledge/link'));
  await expect(createWorkspace({ name: 'Shop', parentPath }, options())).rejects.toThrow('damaged');
  expect(await readdir(parentPath)).toEqual([]);
});
