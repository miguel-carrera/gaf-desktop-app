import path from 'node:path';
import type { PermissionRequest } from '../ipc/index';
import { resolveInside } from '../paths';
import { realPath } from './production-lock';

type Input = Record<string, unknown>;

/** The two folders of a workspace. Each can have several paths, because of symbolic links. */
export interface WorkspaceFolders {
  brain: string[];
  library: string[];
}

const COMMAND_TOOLS = new Set(['Bash', 'PowerShell', 'Monitor']);

const text = (value: unknown): string =>
  typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? '');

function fileOf(input: Input): string | undefined {
  const file = input['file_path'] ?? input['notebook_path'] ?? input['path'];
  return typeof file === 'string' ? file : undefined;
}

/** True if a file is in one of the folders, or is one of them. */
export function isInside(file: string, folders: string[]): boolean {
  return folders.some((folder) => resolveInside(folder, file) !== null);
}

const EDIT_TOOLS = new Set(['Write', 'Edit', 'NotebookEdit']);

export const isCommand = (tool: string): boolean => COMMAND_TOOLS.has(tool);

export const canChangeFiles = (tool: string): boolean => isCommand(tool) || EDIT_TOOLS.has(tool);

/** The parts of a path inside the library, in lower case because most disks ignore case. */
function libraryParts(file: string, library: string[]): string[] | undefined {
  const folder = library.find((candidate) => isInside(file, [candidate]));
  if (!folder) return undefined;
  return path.relative(folder, path.resolve(folder, file)).toLowerCase().split(path.sep);
}

const TASK_DOCUMENTS = new Set(['task-definition.md', 'manifest.yaml', 'automation-doc.md']);

/** True for a direct edit of a document that describes the task, instead of its code. */
export function isTaskDocument(
  tool: string,
  input: Input,
  taskId: string,
  { library }: WorkspaceFolders,
): boolean {
  const file = fileOf(input);
  if (!file || !EDIT_TOOLS.has(tool)) return false;
  const [environment, id, name = '', ...rest] = libraryParts(file, library) ?? [];
  const isInTask = environment === 'test' && id === taskId.toLowerCase();
  return isInTask && rest.length === 0 && TASK_DOCUMENTS.has(name);
}

/**
 * True for a change of the production code, which is only ever made by a deploy. A command can't be
 * judged by its text, so unless the system locks the folder, any command that names it counts.
 */
export function changesProduction(
  tool: string,
  input: Input,
  blockedPath: string | undefined,
  { library }: WorkspaceFolders,
  isLocked: boolean,
): boolean {
  if (!canChangeFiles(tool)) return false;
  const isProduction = (file: string) => {
    const full = path.resolve(library[0] ?? '', file);
    return [full, realPath(full)].some(
      (candidate) => libraryParts(candidate, library)?.[0] === 'production',
    );
  };
  const file = fileOf(input);
  if (file && isProduction(file)) return true;
  if (isLocked || !COMMAND_TOOLS.has(tool)) return false;
  if (blockedPath && isProduction(blockedPath)) return true;
  // NODE_ENV=production isn't the folder.
  return /(^|[^\w=-])production(?![\w-])/i.test(text(input['command']));
}

/** True for a direct edit of the task catalog, which only the framework's scripts may change. */
export function changesCatalog(tool: string, input: Input, { brain }: WorkspaceFolders): boolean {
  const file = fileOf(input);
  if (!file || !EDIT_TOOLS.has(tool)) return false;
  // Most disks ignore case.
  return isInside(
    file.toLowerCase(),
    brain.map((folder) => path.join(folder, 'task-registry').toLowerCase()),
  );
}

/** True for a command that starts a script which the app runs itself, after its own checks. */
export const runsFrameworkScript = (tool: string, input: Input): boolean =>
  COMMAND_TOOLS.has(tool) &&
  /\bnode\b[^|;&\n]*\b(register-task|deploy-task|publish-library)\b/.test(text(input['command']));

/** What the user should know about the place that Claude wants to change, if it's unusual. */
export function placeWarning(
  tool: string,
  input: Input,
  blockedPath: string | undefined,
  folders: WorkspaceFolders,
  taskId: string | undefined,
): string | undefined {
  const file = fileOf(input) ?? blockedPath;
  if (COMMAND_TOOLS.has(tool) && text(input['command']).includes('task-catalog')) {
    return 'This command names the task catalog. It should only be changed with the framework’s scripts.';
  }
  if (!file || !canChangeFiles(tool)) return undefined;
  if (isInside(file, folders.brain)) {
    return 'This is core knowledge. It should only be changed with the buttons in this app.';
  }
  const [place, id] = libraryParts(file, folders.library) ?? [];
  if (place === 'shared') return 'This is a shared library. Other tasks may use it.';
  if (place === 'test' && id && taskId && id !== taskId.toLowerCase()) {
    return `This belongs to another task: ${id}`;
  }
  return undefined;
}

/** One line that says what a tool call is about. */
export function summarizeTool(tool: string, input: Input, folders: string[]): string {
  const file = fileOf(input);
  if (file) {
    for (const folder of folders) {
      const relative = path.relative(path.dirname(folder), file);
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) return relative;
    }
    return file;
  }
  const main =
    input[COMMAND_TOOLS.has(tool) ? 'command' : 'skill'] ??
    input['pattern'] ??
    input['query'] ??
    input['url'] ??
    input['description'] ??
    '';
  return text(main).split('\n')[0]?.slice(0, 200) ?? '';
}

/** Everything that the user needs to decide. Nothing is shortened, so nothing can be hidden. */
export function describeRequest(
  id: string,
  tool: string,
  input: Input,
  reason: string | undefined,
): PermissionRequest {
  const file = fileOf(input);
  const labels: Record<string, string> = {
    command: 'Command',
    content: 'New content',
    old_string: 'Replace',
    new_string: 'With',
    url: 'Address',
    description: 'Claude’s description',
  };
  const details = Object.entries(input)
    .filter(([key]) => !['file_path', 'notebook_path', 'path'].includes(key))
    .map(([key, value]) => ({ label: labels[key] ?? key, text: text(value) }));
  return {
    id,
    tool,
    ...(file && { file }),
    details,
    ...(reason && { reason }),
    isCommand: COMMAND_TOOLS.has(tool),
  };
}
