import { access, constants } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { ClaudeInfo, ClaudePayment, ProgramSource } from '../ipc/index';
import { foldersIn, run, shellFolders } from '../node/programs';

/** The oldest Claude Code that the app was tested with. */
export const MINIMUM_CLAUDE_VERSION = '2.1.353';

export interface FindClaudeOptions {
  /** The path saved in settings, if the user chose one. */
  savedPath?: string | undefined;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
}

/**
 * Variables for Claude Code: the user's own, including any sign-in that they set up with them.
 * If the app was itself started by Claude Code, that session's variables are left out, because
 * they would make this one use the other session's sign-in.
 */
export function claudeEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const isInsideClaude = env['CLAUDECODE'] !== undefined;
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => {
      const name = key.toUpperCase();
      if (name.startsWith('ELECTRON_') || name === 'NODE_OPTIONS') return false;
      return !isInsideClaude || !/^(CLAUDE|ANTHROPIC_)/.test(name);
    }),
  );
}

function isAtLeast(version: string, minimum: string): boolean {
  return version.localeCompare(minimum, 'en', { numeric: true }) >= 0;
}

const authSchema = z.object({
  loggedIn: z.boolean(),
  authMethod: z.string().optional(),
  apiProvider: z.string().optional(),
  subscriptionType: z.string().nullish(),
  apiKeySource: z.string().nullish(),
});

/** Asks Claude Code how the user is signed in. Reads no credentials. */
async function readPayment(
  file: string,
  env: NodeJS.ProcessEnv,
): Promise<{ payment?: ClaudePayment; problem?: string }> {
  // It fails if nobody is signed in, but prints the same information.
  const { output } = await run(file, ['auth', 'status'], env);
  let status: z.infer<typeof authSchema>;
  try {
    status = authSchema.parse(JSON.parse(output));
  } catch {
    return { problem: 'Claude Code didn’t say whether you are signed in.' };
  }
  if (!status.loggedIn) return {};
  const { authMethod, apiProvider, subscriptionType, apiKeySource } = status;
  if (authMethod === 'third_party') {
    return { payment: { kind: 'provider', provider: apiProvider ?? 'another provider' } };
  }
  if (authMethod === 'api_key') {
    return { payment: { kind: 'api-key', ...(apiKeySource && { source: apiKeySource }) } };
  }
  if (authMethod === 'claude.ai') {
    return { payment: { kind: 'plan', ...(subscriptionType && { plan: subscriptionType }) } };
  }
  return { payment: { kind: 'unknown' } };
}

function commonFolders(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): string[] {
  const native = path.join(home, '.local', 'bin');
  if (platform !== 'win32') return [native, '/opt/homebrew/bin', '/usr/local/bin'];
  const localData = env['LOCALAPPDATA'] ?? path.join(home, 'AppData', 'Local');
  return [native, path.join(localData, 'Microsoft', 'WinGet', 'Links')];
}

/**
 * Finds the user's Claude Code: the saved path, then the app's PATH, then common install folders,
 * then the login shell's PATH. Also reads how the user is signed in.
 */
export async function findClaude({
  savedPath,
  env = claudeEnvironment(),
  platform = process.platform,
  home = os.homedir(),
}: FindClaudeOptions = {}): Promise<ClaudeInfo> {
  const checked = new Set<string>();
  let tooOld: ClaudeInfo | undefined;

  async function check(file: string, source: ProgramSource): Promise<ClaudeInfo | undefined> {
    if (checked.has(file)) return undefined;
    checked.add(file);
    try {
      await access(file, constants.X_OK);
    } catch {
      return undefined;
    }
    const { output } = await run(file, ['--version'], env);
    const version = /^(\d+\.\d+\.\d+)\S* \(Claude Code\)/.exec(output)?.[1];
    if (!version) return undefined;
    const found = { path: file, version, source };
    if (isAtLeast(version, MINIMUM_CLAUDE_VERSION)) {
      return { ...found, supported: true, ...(await readPayment(file, env)) };
    }
    tooOld ??= { ...found, supported: false };
    return undefined;
  }

  let problem: string | undefined;
  if (savedPath) {
    const saved = await check(savedPath, 'saved');
    if (saved) return saved;
    if (!tooOld) problem = `The chosen Claude Code doesn’t work: ${savedPath}`;
  }

  const searches: [ProgramSource, () => string[] | Promise<string[]>][] = [
    ['path', () => foldersIn(env['PATH'] ?? env['Path'], platform)],
    ['common', () => commonFolders(env, platform, home)],
    ['shell', () => shellFolders(env, platform)],
  ];
  const command = platform === 'win32' ? 'claude.exe' : 'claude';
  for (const [source, folders] of searches) {
    for (const folder of await folders()) {
      const found = await check(path.join(folder, command), source);
      if (found) return { ...(problem && { problem }), ...found };
    }
  }

  if (tooOld) {
    problem ??= `Claude Code ${tooOld.version} is too old. Version ${MINIMUM_CLAUDE_VERSION} or later is needed.`;
  }
  return { ...(tooOld ?? { supported: false }), ...(problem && { problem }) };
}
