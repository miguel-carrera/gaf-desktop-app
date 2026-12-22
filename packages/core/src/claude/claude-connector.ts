import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import type { PlanLimit } from '../ipc/index';
import { killTree } from '../node/programs';
import {
  CONSOLE_SERVER,
  type AgentEvent,
  type AgentRequest,
  type AgentRun,
  type Connector,
} from '../sessions/connector';
import { startToolServer, type ServedTool, type ToolServer } from './tool-server';

const PERMISSION_TOOL = 'ask_permission';
/** The user can take this long to answer. Without it, Claude Code gives up after a minute. */
const ANSWER_TIMEOUT_MS = 24 * 60 * 60 * 1000;
const MAX_PROBLEM = 2000;

const ERROR_HELP: Partial<Record<string, string>> = {
  authentication_failed: 'Claude Code isn’t signed in, or the sign-in no longer works.',
  rate_limit: 'You’ve reached a usage limit. You can continue this session later.',
  billing_error: 'There is a problem with the payment for your account.',
  overloaded: 'Claude is busy right now. Try again in a few minutes.',
};

const inputSchema = z.record(z.string(), z.unknown());
/** Set on what helpers of Claude write, which is for Claude and not for the user. */
const parent = z.string().nullish();
const windowSchema = z.object({ utilization: z.number(), resetsAt: z.number().optional() });
const count = z.number().nullish();

/** The parts of Claude Code's output that the app uses. Everything else is ignored. */
const messageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('system'), subtype: z.string(), session_id: z.string().optional() }),
  z.object({
    type: z.literal('stream_event'),
    parent_tool_use_id: parent,
    event: z.object({
      type: z.string(),
      delta: z.object({ type: z.string().optional(), text: z.string().optional() }).optional(),
    }),
  }),
  z.object({
    type: z.literal('assistant'),
    parent_tool_use_id: parent,
    error: z.string().nullish(),
    message: z.object({
      content: z.array(
        z.object({
          type: z.string(),
          text: z.string().optional(),
          id: z.string().optional(),
          name: z.string().optional(),
          input: inputSchema.optional(),
        }),
      ),
    }),
  }),
  z.object({
    type: z.literal('user'),
    parent_tool_use_id: parent,
    message: z.object({
      content: z.union([
        z.string(),
        z.array(
          z.object({
            type: z.string(),
            tool_use_id: z.string().optional(),
            is_error: z.boolean().nullish(),
          }),
        ),
      ]),
    }),
  }),
  z.object({
    type: z.literal('rate_limit_event'),
    rate_limit_info: z.object({
      unifiedWindows: z.object({
        five_hour: windowSchema.optional(),
        seven_day: windowSchema.optional(),
      }),
    }),
  }),
  z.object({
    type: z.literal('result'),
    is_error: z.boolean(),
    result: z.string().nullish(),
    errors: z.array(z.string()).nullish(),
    usage: z.object({
      input_tokens: count,
      output_tokens: count,
      cache_creation_input_tokens: count,
      cache_read_input_tokens: count,
    }),
  }),
]);

function toLimit(
  period: PlanLimit['period'],
  window: z.infer<typeof windowSchema> | undefined,
): PlanLimit[] {
  if (!window) return [];
  const { utilization, resetsAt } = window;
  return [
    {
      period,
      usedPercent: Math.round(utilization * 100),
      ...(resetsAt && { resetsAt: new Date(resetsAt * 1000).toISOString() }),
    },
  ];
}

/** Translates one line of Claude Code's output. */
export function readClaudeLine(line: string): AgentEvent[] {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return [];
  }
  const parsed = messageSchema.safeParse(value);
  if (!parsed.success) return [];
  const message = parsed.data;
  if ('parent_tool_use_id' in message && message.parent_tool_use_id) return [];

  switch (message.type) {
    case 'system':
      return message.subtype === 'init' && message.session_id
        ? [{ type: 'started', conversationId: message.session_id }]
        : [];

    case 'stream_event': {
      const { type, delta } = message.event;
      if (type !== 'content_block_delta' || delta?.type !== 'text_delta' || !delta.text) return [];
      return [{ type: 'delta', text: delta.text }];
    }

    case 'assistant':
      return message.message.content.flatMap((block): AgentEvent[] => {
        if (block.type === 'text' && block.text?.trim()) {
          if (!message.error) return [{ type: 'text', text: block.text }];
          const help = ERROR_HELP[message.error];
          return [{ type: 'error', text: help ? `${help}\n${block.text}` : block.text }];
        }
        if (block.type === 'tool_use' && block.id && block.name) {
          return [{ type: 'tool', id: block.id, name: block.name, input: block.input ?? {} }];
        }
        return [];
      });

    case 'user': {
      const { content } = message.message;
      if (typeof content === 'string') return [];
      return content.flatMap(({ type, tool_use_id: id, is_error }): AgentEvent[] =>
        type === 'tool_result' && id ? [{ type: 'tool-result', id, failed: !!is_error }] : [],
      );
    }

    case 'rate_limit_event': {
      const { five_hour, seven_day } = message.rate_limit_info.unifiedWindows;
      const limits = [...toLimit('five-hour', five_hour), ...toLimit('seven-day', seven_day)];
      return [{ type: 'limits', limits }];
    }

    case 'result': {
      const { usage, is_error, result, errors } = message;
      const tokens = Object.values(usage).reduce<number>((sum, value) => sum + (value ?? 0), 0);
      const text = result || errors?.join('\n') || 'Claude Code stopped without saying why.';
      return [{ type: 'usage', tokens }, ...(is_error ? [{ type: 'error', text } as const] : [])];
    }
  }
}

function claudeArguments(request: AgentRequest, configFile: string): string[] {
  return [
    '--print',
    '--output-format=stream-json',
    '--verbose',
    '--include-partial-messages',
    '--permission-mode=default',
    `--permission-prompt-tool=mcp__${CONSOLE_SERVER}__${PERMISSION_TOOL}`,
    `--mcp-config=${configFile}`,
    // The user's own rules, hooks, and servers could allow things without asking here.
    '--strict-mcp-config',
    '--setting-sources=',
    // Claude asks in its answer instead, and the user replies.
    '--disallowed-tools=AskUserQuestion',
    // Claude Code reads files in the workspace without asking, so it has to know these itself.
    `--settings=${JSON.stringify({ permissions: { deny: request.secretFiles.map((file) => `Read(${file})`) } })}`,
    `--plugin-dir=${request.pluginPath}`,
    ...request.otherFolders.map((folder) => `--add-dir=${folder}`),
    `--append-system-prompt=${request.instructions}`,
    ...(request.conversationId ? [`--resume=${request.conversationId}`] : []),
  ];
}

/** Keeps a proxy from getting the requests that Claude Code sends to the app. */
function withoutProxy(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const hosts = [env['NO_PROXY'] ?? env['no_proxy'], '127.0.0.1'].filter(Boolean).join(',');
  return { ...env, NO_PROXY: hosts, no_proxy: hosts };
}

function permissionTool({ ask }: AgentRequest): ServedTool {
  return {
    name: PERMISSION_TOOL,
    description: 'Asks the user for permission. Only for Claude Code itself.',
    input: z.object({ tool_name: z.string(), input: inputSchema, tool_use_id: z.string() }),
    run: async (value, signal) => {
      const {
        tool_name: tool,
        input,
        tool_use_id: id,
      } = value as {
        tool_name: string;
        input: Record<string, unknown>;
        tool_use_id: string;
      };
      const answer = await ask({ id, tool, input, signal });
      return JSON.stringify(
        answer.allow
          ? { behavior: 'allow', updatedInput: input }
          : { behavior: 'deny', message: answer.message },
      );
    },
  };
}

/**
 * Runs the Claude Code that the user installed, with its documented command line. It reaches the
 * app's tools, and asks for permission, through a server that only it can use.
 */
export const connectClaude: Connector = (request): AgentRun => {
  let child: ChildProcess | undefined;
  let isStopped = false;
  const isWindows = process.platform === 'win32';

  const kill = () => {
    isStopped = true;
    if (child?.pid && child.exitCode === null) killTree(child.pid, 'SIGKILL');
  };

  async function* start(configFile: string): AsyncGenerator<AgentEvent> {
    const program = request.programPath;
    const args = claudeArguments(request, configFile);
    const [command, commandArgs] = request.wrapCommand?.(program, args) ?? [program, args];
    if (isStopped) return;
    const started = spawn(command, commandArgs, {
      cwd: request.cwd,
      env: withoutProxy(request.env),
      stdio: 'pipe',
      windowsHide: true,
      // Its own group, so that it can be ended together with everything it started.
      detached: !isWindows,
    });
    child = started;
    let problem = '';
    started.stderr.setEncoding('utf8').on('data', (text: string) => {
      problem = (problem + text).slice(-MAX_PROBLEM);
    });
    const ended = new Promise<number | null>((resolve) => {
      started.on('error', (error) => {
        problem = error.message;
        resolve(null);
      });
      started.on('close', resolve);
    });
    // Claude Code can end before it has read the message. How it ended says why.
    started.stdin.on('error', () => {});
    started.stdin.end(request.prompt);

    let hasResult = false;
    for await (const line of createInterface({ input: started.stdout })) {
      for (const event of readClaudeLine(line)) {
        if (event.type === 'usage') hasResult = true;
        yield event;
      }
    }
    const code = await ended;
    if (!hasResult || code !== 0) {
      throw new Error(problem.trim() || `Claude Code ended unexpectedly (${code ?? 'no code'}).`);
    }
  }

  async function* run(): AsyncGenerator<AgentEvent> {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'gaf-console-'));
    let server: ToolServer | undefined;
    try {
      server = await startToolServer(CONSOLE_SERVER, [permissionTool(request), ...request.tools]);
      const configFile = path.join(folder, 'tools.json');
      const config = {
        type: 'http',
        url: server.url,
        headers: { Authorization: server.authorization },
        timeout: ANSWER_TIMEOUT_MS,
        alwaysLoad: true,
      };
      // In a file that only the user can read, because everyone can see a program's arguments.
      await writeFile(configFile, JSON.stringify({ mcpServers: { [CONSOLE_SERVER]: config } }), {
        mode: 0o600,
      });
      yield* start(configFile);
    } finally {
      server?.close();
      await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
    }
  }

  return {
    events: run(),
    stop: () => {
      isStopped = true;
      // Windows can't interrupt a program without a window, so it ends right away.
      if (isWindows) kill();
      else child?.kill('SIGINT');
    },
    kill,
  };
};
