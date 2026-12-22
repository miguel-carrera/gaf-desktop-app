import { access, constants, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { readText } from '../base/files';
import type { ProgramSource, ToolInfo, ToolsInfo } from '../ipc/index';
import { foldersIn, run, shellFolders } from './programs';

interface Search {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  home: string;
}

interface Tool {
  /** Names of the program, without ".exe". */
  commands: string[];
  /** Finds the version in what `--version` prints. */
  version: RegExp;
  windowsFolders: (programFiles: string, localData: string) => string[] | Promise<string[]>;
}

const GIT: Tool = {
  commands: ['git'],
  version: /^git version (\d+(?:\.\d+)+)/,
  windowsFolders: (programFiles, localData) =>
    [programFiles, path.join(localData, 'Programs')].map((root) => path.join(root, 'Git', 'cmd')),
};

/** Only Python 3: version 2 is no longer supported by anyone. */
const PYTHON: Tool = {
  commands: ['python3', 'python'],
  version: /^Python (3(?:\.\d+)+)/,
  windowsFolders: async (programFiles, localData) => {
    const root = path.join(localData, 'Programs', 'Python');
    const names = await readdir(root).catch(() => []);
    const newest = names.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    return [...newest.map((name) => path.join(root, name)), path.join(programFiles, 'Python3')];
  },
};

/**
 * On a Mac, the system's git and python3 are placeholders until Apple's developer tools are
 * installed. Starting one then opens a window that offers to install them.
 */
async function hasDeveloperTools(env: NodeJS.ProcessEnv): Promise<boolean> {
  const { succeeded, output } = await run('/usr/bin/xcode-select', ['-p'], env);
  if (!succeeded) return false;
  return access(output.trim()).then(
    () => true,
    () => false,
  );
}

async function findTool(tool: Tool, { env, platform, home }: Search): Promise<ToolInfo> {
  const checked = new Set<string>();
  async function check(file: string, source: ProgramSource): Promise<ToolInfo | undefined> {
    if (checked.has(file)) return undefined;
    checked.add(file);
    try {
      await access(file, constants.X_OK);
    } catch {
      return undefined;
    }
    const isPlaceholder = platform === 'darwin' && path.dirname(file) === '/usr/bin';
    if (isPlaceholder && !(await hasDeveloperTools(env))) return undefined;
    const version = tool.version.exec((await run(file, ['--version'], env)).output)?.[1];
    return version ? { path: file, version, source } : undefined;
  }

  const isWindows = platform === 'win32';
  const commonFolders = () =>
    isWindows
      ? tool.windowsFolders(
          env['ProgramFiles'] ?? 'C:\\Program Files',
          env['LOCALAPPDATA'] ?? path.join(home, 'AppData', 'Local'),
        )
      : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
  const searches: [ProgramSource, () => string[] | Promise<string[]>][] = [
    ['path', () => foldersIn(env['PATH'] ?? env['Path'], platform)],
    ['shell', () => shellFolders(env, platform)],
    ['common', commonFolders],
  ];
  for (const [source, folders] of searches) {
    for (const folder of await folders()) {
      for (const command of tool.commands) {
        const found = await check(
          path.join(folder, isWindows ? `${command}.exe` : command),
          source,
        );
        if (found) return found;
      }
    }
  }
  return {};
}

const configSchema = z.object({ automation_runtime: z.enum(['nodejs', 'python']) });

/** The language environment that the workspace chose for new tasks, if it says so. */
async function readRuntime(brainPath: string): Promise<ToolsInfo['runtime']> {
  try {
    const content = await readText(path.join(brainPath, 'project-config.yaml'));
    return configSchema.safeParse(parse(content ?? '')).data?.automation_runtime;
  } catch {
    return undefined;
  }
}

/** Finds the programs that a workspace may use, besides Node and Claude Code. */
export async function findTools(
  brainPath: string,
  { env = process.env, platform = process.platform, home = os.homedir() }: Partial<Search> = {},
): Promise<ToolsInfo> {
  const search = { env, platform, home };
  const [git, python, runtime] = await Promise.all([
    findTool(GIT, search),
    findTool(PYTHON, search),
    readRuntime(brainPath),
  ]);
  return { git, python, ...(runtime && { runtime }) };
}
