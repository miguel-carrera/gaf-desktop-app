import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveInside } from '../paths';

const SANDBOX = '/usr/bin/sandbox-exec';

/** Whether this system can limit what a program, and everything it starts, can read and change. */
export const canConfine = (): boolean => process.platform === 'darwin' && existsSync(SANDBOX);

/** The real path of a file, even if the last parts of it don't exist yet. */
export function realPath(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    const parent = path.dirname(file);
    return parent === file ? file : path.join(realPath(parent), path.basename(file));
  }
}

export interface Confinement {
  libraryPath: string;
  brainPath: string;
  /** The folder with the GAF skills. */
  pluginPath: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
  /** Folders for temporary files, which every program needs. */
  temporary?: string[];
}

/** Where package managers keep downloads. Without these, installing a package fails. */
const CACHES = [
  '.npm',
  '.cache',
  ...['pip', 'pnpm', 'node-gyp', 'Yarn'].map((name) => `Library/Caches/${name}`),
];

/** Programs that developers often install in their home folder, and the settings of a shell. */
const TOOLS = [
  ...['.nvm', '.volta', '.fnm', '.asdf', '.pyenv', '.rbenv', '.bun', '.deno', '.cargo', '.rustup'],
  ...['bin', 'lib', 'share/claude', 'share/fnm', 'share/mise', 'share/uv'].map(
    (name) => `.local/${name}`,
  ),
  ...['go', 'Library/pnpm', 'Library/Python', 'Library/Application Support/fnm'],
  ...['.zshenv', '.zprofile', '.zshrc', '.zlogin', '.profile', '.bash_profile', '.bashrc'],
  ...['.gitconfig', '.config/git', '.npmrc', '.yarnrc', '.CFUserTextEncoding'],
];

/** What Git, Node, and Claude Code read in the folders above a workspace, if it's there. */
const ABOVE = ['package.json', '.git', '.gitignore', 'CLAUDE.md', 'CLAUDE.local.md', '.claude'];

/** The parts of Claude Code's own folder that its commands read. */
const SHARED_CLAUDE = ['shell-snapshots', 'session-env'];

/** What could make a later session, outside this app, run something. */
const CLAUDE_SETTINGS = [
  ...['settings.json', 'settings.local.json', 'CLAUDE.md', 'keybindings.json'],
  ...['agents', 'commands', 'hooks', 'output-styles', 'plugins', 'rules', 'skills', 'workflows'],
];

/** Folders in which `/tmp` and the system's own temporary folder are. */
export function temporaryFolders(): string[] {
  const own = realPath(os.tmpdir());
  // Next to it, the system keeps a folder for caches.
  const caches = path.basename(own) === 'T' ? [path.join(path.dirname(own), 'C')] : [];
  return [...new Set([own, ...caches, '/private/tmp', '/private/var/tmp'])];
}

/** The folders in the home folder that hold programs on the PATH. */
function programFolders(env: NodeJS.ProcessEnv, home: string): string[] {
  return (env['PATH'] ?? '')
    .split(path.delimiter)
    .filter((folder) => path.isAbsolute(folder) && isBelow(folder, home))
    .flatMap((folder) =>
      // Programs in "bin" use the files in "lib".
      path.basename(folder) === 'bin' ? [folder, path.join(path.dirname(folder), 'lib')] : [folder],
    );
}

/** True for a path in a folder, but not for the folder itself. */
const isBelow = (file: string, folder: string): boolean =>
  resolveInside(folder, file) !== null && path.relative(folder, file) !== '';

function parentsOf(folder: string): string[] {
  const parent = path.dirname(folder);
  return parent === folder ? [] : [parent, ...parentsOf(parent)];
}

/** The folders that Claude Code and its commands can use. */
function allowedFolders({
  libraryPath,
  brainPath,
  pluginPath,
  env = process.env,
  home = os.homedir(),
  temporary = temporaryFolders(),
}: Confinement): { writable: string[]; readable: string[]; ofClaude: string[] } {
  const inHome = (names: string[]) => names.map((name) => path.join(home, name));
  const claudeFolder = env['CLAUDE_CONFIG_DIR'] ?? path.join(home, '.claude');
  const writable = [libraryPath, brainPath, ...temporary, '/dev', ...inHome(CACHES)];
  const above = [libraryPath, brainPath]
    .flatMap((folder) => parentsOf(realPath(folder)))
    .filter((folder) => isBelow(folder, realPath(home)));
  return {
    writable,
    readable: [
      ...writable,
      pluginPath,
      ...programFolders(env, home),
      ...inHome(TOOLS),
      ...SHARED_CLAUDE.map((name) => path.join(claudeFolder, name)),
      ...above.flatMap((folder) => ABOVE.map((name) => path.join(folder, name))),
    ],
    ofClaude: [
      claudeFolder,
      ...inHome(['.local/state/claude', 'Library/Caches/claude-cli-nodejs']),
    ],
  };
}

/** Whether the limits let Claude read or change a file. */
export function isReachable(limits: Confinement, file: string, isChange: boolean): boolean {
  const { writable, readable, ofClaude } = allowedFolders(limits);
  const target = realPath(file);
  const isIn = (folders: string[]) =>
    folders.some((folder) => resolveInside(realPath(folder), target) !== null);
  if (isIn(ofClaude)) return true;
  if (isChange) return isIn(writable);
  return !isIn([limits.home ?? os.homedir(), '/Volumes']) || isIn(readable);
}

const listNames = (folder: string): string[] => {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
};

/** Every Node that the user's commands may start, by its real path. */
function nodePrograms(env: NodeJS.ProcessEnv, home: string): string[] {
  const versions: [folder: string, below: string][] = [
    ['.nvm/versions/node', 'bin'],
    ['.volta/tools/image/node', 'bin'],
    ['.asdf/installs/nodejs', 'bin'],
    ['.local/share/mise/installs/node', 'bin'],
    ['Library/Application Support/fnm/node-versions', 'installation/bin'],
    ['.local/share/fnm/node-versions', 'installation/bin'],
  ];
  const folders = [
    ...(env['PATH'] ?? '').split(path.delimiter).filter((folder) => path.isAbsolute(folder)),
    ...['/opt/homebrew/bin', '/usr/local/bin'],
    ...versions.flatMap(([folder, below]) =>
      listNames(path.join(home, folder)).map((name) => path.join(home, folder, name, below)),
    ),
  ];
  const programs = folders.map((folder) => path.join(folder, 'node')).filter(existsSync);
  return [...new Set(programs.map(realPath))];
}

/** True for a program that another one runs, such as Node. */
function isScript(file: string): boolean {
  try {
    return readFileSync(file).subarray(0, 2).toString() === '#!';
  } catch {
    return false;
  }
}

/**
 * The command that starts Claude Code so that the system limits it, and everything it starts:
 *
 * - Nothing can change the production code or the task catalog.
 * - Only the workspace, temporary files, and the caches of package managers can be changed.
 * - The rest of the user's home folder and other disks can't be read.
 * - Only Node can read the config files of the shared clients, and nothing can change them. They
 *   hold the user's keys: a task needs them to run, but Claude must not see them.
 * - Nothing can ask the system to start a program outside these limits.
 *
 * Claude Code has no wider access than its commands, except to its own files: its commands can
 * start it too, and its own "grep" and "find" do.
 */
export function confinedCommand(
  limits: Confinement,
  command: string,
  args: string[],
): [command: string, args: string[]] {
  const { libraryPath, brainPath, env = process.env, home = os.homedir() } = limits;
  const { writable, readable, ofClaude } = allowedFolders(limits);
  const values: string[] = [];
  /** Passes a path as a parameter, so that no character in it can change the rules. */
  const parameter = (value: string) => {
    const known = values.indexOf(value);
    return `(param "P${known >= 0 ? known : values.push(value) - 1}")`;
  };
  // The system compares real paths. The path itself may be a link that doesn't exist yet.
  const inside = (folders: string[]) =>
    [...new Set(folders.flatMap((folder) => [folder, realPath(folder)]))]
      .map((folder) => `(subpath ${parameter(folder)})`)
      .join(' ');
  const inHome = (names: string[]) => names.map((name) => path.join(home, name));

  const library = realPath(libraryPath);
  const claudeFolder = env['CLAUDE_CONFIG_DIR'] ?? path.join(home, '.claude');
  const claudeFile = `(prefix ${parameter(path.join(realPath(home), '.claude.json'))})`;
  // A script runs as its interpreter, which its commands can also use.
  const program = realPath(command);
  const isClaude = isScript(program) ? '' : `(process-path ${parameter(program)})`;
  const onlyClaude = (filter: string) =>
    isClaude ? `(require-all ${isClaude} (require-any ${filter}))` : filter;

  const locked = [path.join(library, 'Production'), path.join(brainPath, 'task-registry')];
  const clients = realPath(path.join(library, 'shared', 'clients'));
  const configFiles = `(require-all (subpath ${parameter(clients)}) (regex #"/[cC][oO][nN][fF][iI][gG]\\.[jJ][sS][oO][nN]$") (require-not (regex #"/node_modules/")))`;
  const nodes = nodePrograms(env, home).map((file) => `(process-path ${parameter(file)})`);
  // Renaming a parent folder would move the locked folders and files out of their paths.
  const parents = [
    ...[library, realPath(brainPath), clients].flatMap((folder) => [folder, ...parentsOf(folder)]),
    ...listNames(clients)
      .map((name) => path.join(clients, name))
      .filter((folder) => existsSync(path.join(folder, 'config.json'))),
  ];
  const keychains = `(require-all (process-path "/usr/bin/security") ${inside(inHome(['Library/Keychains']))})`;
  const sockets = [
    '/private/var/run/docker.sock',
    ...inHome(['.docker', '.colima', '.orbstack']),
    `/private/tmp/tmux-${String(process.getuid?.() ?? 0)}`,
  ];

  // The last rule that matches decides.
  const rules = [
    '(version 1)',
    '(allow default)',
    '(deny file-write*)',
    `(allow file-write* ${inside(writable)})`,
    `(allow file-write* ${onlyClaude(`${inside(ofClaude)} ${claudeFile}`)})`,
    // The system's own program for passwords. Claude Code keeps its sign-in there.
    `(allow file-write* ${keychains})`,
    `(deny file-write* ${inside(CLAUDE_SETTINGS.map((name) => path.join(claudeFolder, name)))})`,
    `(deny file-write* ${inside(locked)} ${[...new Set(parents)].map((folder) => `(literal ${parameter(folder)})`).join(' ')})`,

    `(deny file-read-data ${inside([home, '/Volumes'])})`,
    `(allow file-read-data ${inside([...readable, program])})`,
    `(allow file-read-data ${onlyClaude(`${inside(ofClaude)} ${claudeFile}`)})`,
    `(allow file-read-data ${keychains})`,

    `(deny file-read-data file-write* ${configFiles})`,
    ...(nodes.length > 0
      ? [`(allow file-read-data (require-all (require-any ${nodes.join(' ')}) ${configFiles}))`]
      : []),
    // A copy of a whole folder would include them, without reading them.
    `(deny file-clone (literal ${parameter(library)}) (subpath ${parameter(path.dirname(clients))}))`,

    // A program that the system, another app, or a server starts wouldn't have these limits.
    '(deny lsopen)',
    '(deny appleevent-send)',
    '(deny job-creation)',
    `(deny network-outbound ${sockets.map((socket) => `(remote unix-socket (subpath ${parameter(socket)}))`).join(' ')})`,
  ];
  return [
    SANDBOX,
    [
      ...values.flatMap((value, index) => ['-D', `P${index}=${value}`]),
      '-p',
      rules.join('\n'),
      command,
      ...args,
    ],
  ];
}

/** The size and time of every production file, to notice changes where they can't be prevented. */
export async function readProduction(libraryPath: string): Promise<Map<string, string>> {
  const folder = path.join(libraryPath, 'Production');
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  const files = await Promise.all(
    entries
      .filter((entry) => !entry.isDirectory())
      .map(async (entry) => {
        const file = path.join(entry.parentPath, entry.name);
        const info = await stat(file).catch(() => undefined);
        return [path.relative(libraryPath, file), `${info?.size}/${info?.mtimeMs}`] as const;
      }),
  );
  return new Map(files);
}

export function changedFiles(before: Map<string, string>, after: Map<string, string>): string[] {
  return [...new Set([...before.keys(), ...after.keys()])].filter(
    (file) => before.get(file) !== after.get(file),
  );
}
