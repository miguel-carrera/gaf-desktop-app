import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { ActionRecord, Workspace } from '../adapter/types';
import { childEnvironment } from '../runs/run-manager';

const TIMEOUT_MS = 60_000;
const PAYLOAD_NAME = 'payload.json';

/** One call of a framework script, ready to be shown to the user and then run. */
export interface PlannedAction {
  title: string;
  /** What the script will change, for the user. */
  effect: string;
  /** File name in the Brain's scripts folder. */
  script: string;
  args: string[];
  /** Passed to the script in a temporary JSON file. */
  payload?: Record<string, unknown>;
  /** Passed to a second call of the same script, if the first one succeeds. */
  nextPayload?: Record<string, unknown>;
}

export function commandText({ script, args, payload, nextPayload }: PlannedAction): string {
  const command = ['node', `scripts/${script}`, ...args, ...(payload ? [PAYLOAD_NAME] : [])];
  return Array<string>(nextPayload ? 2 : 1)
    .fill(command.join(' '))
    .join('\n');
}

/** The payload of each call, or nothing if the script doesn't take one. */
export const payloadText = ({ payload, nextPayload }: PlannedAction): string | undefined =>
  payload &&
  [payload, nextPayload]
    .filter((value) => value !== undefined)
    .map((value) => JSON.stringify(value, null, 2))
    .join('\n\n');

/** Runs the workspace's own framework scripts, one at a time. */
export class ActionRunner {
  #last: Promise<unknown> = Promise.resolve();

  /** Always returns a record, also if the script fails. */
  run(
    action: PlannedAction,
    workspace: Pick<Workspace, 'brainPath' | 'libraryPath'>,
    nodePath: string,
  ): Promise<ActionRecord> {
    // The scripts read and rewrite whole files, so two at once could lose a change.
    const result = this.#last.then(() => runScript(action, workspace, nodePath));
    this.#last = result.catch(() => undefined);
    return result;
  }
}

async function runScript(
  action: PlannedAction,
  { brainPath, libraryPath }: Pick<Workspace, 'brainPath' | 'libraryPath'>,
  nodePath: string,
): Promise<ActionRecord> {
  const payload = payloadText(action);
  const calls = action.nextPayload ? [action.payload, action.nextPayload] : [action.payload];
  const startedAt = new Date().toISOString();
  const folder = await mkdtemp(path.join(tmpdir(), 'gaf-action-'));
  try {
    const env = {
      ...childEnvironment(process.env, nodePath),
      AUTOMATIONS_LIBRARY_PATH: libraryPath,
    };
    const outputs: string[] = [];
    let exitCode: number | undefined;
    for (const data of calls) {
      const args = [path.join(brainPath, 'scripts', action.script), ...action.args];
      if (data) {
        const file = path.join(folder, PAYLOAD_NAME);
        await writeFile(file, JSON.stringify(data, null, 2));
        args.push(file);
      }
      const result = await collect(nodePath, args, brainPath, env);
      outputs.push(result.output);
      exitCode = result.exitCode;
      if (exitCode !== 0) break;
    }
    return {
      id: randomUUID(),
      title: action.title,
      startedAt,
      command: commandText(action),
      ...(payload !== undefined && { payload }),
      ...(exitCode !== undefined && { exitCode }),
      output: explain(outputs.join('\n\n'), brainPath),
      succeeded: exitCode === 0,
    };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function collect(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<{ exitCode?: number; output: string }>((resolve) => {
    let output = '';
    const child = spawn(file, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      output += '\nThe script took too long and was stopped. Check the files before trying again.';
      child.kill('SIGKILL');
    }, TIMEOUT_MS);
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', (text: string) => (output += text));
    }
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ output: `The script couldn't start: ${error.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const text = stripVTControlCharacters(output).trim();
      resolve({ output: text, ...(code !== null && { exitCode: code }) });
    });
  });
}

/** Adds what to do about a problem that the script itself doesn't explain. */
function explain(output: string, brainPath: string): string {
  if (!output.includes("Cannot find module 'yaml'")) return output;
  return (
    'The framework’s scripts need to be set up once. Run this in a terminal, then try again:\n' +
    `npm install --prefix "${path.join(brainPath, 'scripts')}"\n\n${output}`
  );
}
