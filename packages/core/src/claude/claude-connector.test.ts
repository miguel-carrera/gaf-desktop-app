import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AgentEvent, AgentRequest, AgentRun } from '../sessions/connector';
import { connectClaude, readClaudeLine } from './claude-connector';
import { startToolServer } from './tool-server';

const read = (value: object) => readClaudeLine(JSON.stringify(value));

describe('Claude Code’s output', () => {
  const content = (block: object, more: object = {}) =>
    read({ type: 'assistant', message: { content: [block] }, ...more });

  it('is translated', () => {
    expect(read({ type: 'system', subtype: 'init', session_id: 'c1' })).toEqual([
      { type: 'started', conversationId: 'c1' },
    ]);
    const event = { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hel' } };
    expect(read({ type: 'stream_event', event })).toEqual([{ type: 'delta', text: 'Hel' }]);
    expect(content({ type: 'text', text: 'Hello' })).toEqual([{ type: 'text', text: 'Hello' }]);
    expect(content({ type: 'tool_use', id: 't', name: 'Bash', input: { command: 'ls' } })).toEqual([
      { type: 'tool', id: 't', name: 'Bash', input: { command: 'ls' } },
    ]);
    const result = { type: 'tool_result', tool_use_id: 't', is_error: true };
    expect(read({ type: 'user', message: { content: [result] } })).toEqual([
      { type: 'tool-result', id: 't', failed: true },
    ]);
    const five_hour = { utilization: 0.49, resetsAt: 1797891600 };
    const rate_limit_info = { unifiedWindows: { five_hour } };
    expect(read({ type: 'rate_limit_event', rate_limit_info })).toEqual([
      {
        type: 'limits',
        limits: [
          { period: 'five-hour', usedPercent: 49, resetsAt: new Date(1797891600000).toISOString() },
        ],
      },
    ]);
    const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 };
    expect(read({ type: 'result', is_error: false, result: 'x', usage })).toEqual([
      { type: 'usage', tokens: 115 },
    ]);
  });

  it('explains problems', () => {
    const [error] = content({ type: 'text', text: 'x' }, { error: 'authentication_failed' });
    expect(error).toMatchObject({ type: 'error' });
    expect(error).toHaveProperty('text', expect.stringContaining('isn’t signed in'));
    expect(read({ type: 'result', is_error: true, errors: ['Broken'], usage: {} })).toEqual([
      { type: 'usage', tokens: 0 },
      { type: 'error', text: 'Broken' },
    ]);
  });

  it('leaves out helpers, and anything unknown', () => {
    expect(content({ type: 'text', text: 'x' }, { parent_tool_use_id: 'helper' })).toEqual([]);
    expect(content({ type: 'thinking', thinking: 'x' })).toEqual([]);
    expect(read({ type: 'new' })).toEqual([]);
    expect(readClaudeLine('Warning')).toEqual([]);
  });
});

it('offers tools only to a caller with the right key', async () => {
  const run = vi.fn((input: Record<string, unknown>) =>
    Promise.resolve(`Got ${String(input['a'])}`),
  );
  const input = z.object({ a: z.string() });
  const server = await startToolServer('test', [{ name: 'echo', description: 'Echo', input, run }]);
  const call = (authorization: string, args: object, method = 'tools/call') =>
    fetch(server.url, {
      method: 'POST',
      headers: { authorization },
      body: JSON.stringify({ id: 1, method, params: { name: 'echo', arguments: args } }),
    });
  expect(server.url).toContain('127.0.0.1');
  expect((await call('Bearer wrong', { a: 'x' })).status).toBe(401);
  expect(run).not.toHaveBeenCalled();
  expect(await (await call(server.authorization, { a: 'x' })).json()).toMatchObject({
    result: { content: [{ text: 'Got x' }], isError: false },
  });
  expect(await (await call(server.authorization, { a: 1 })).json()).toMatchObject({
    result: { isError: true },
  });
  expect(run).toHaveBeenCalledOnce();
  expect(await (await call(server.authorization, {}, 'tools/list')).json()).toMatchObject({
    result: { tools: [{ name: 'echo', inputSchema: { required: ['a'] } }] },
  });
  server.close();
  await expect(call(server.authorization, { a: 'x' })).rejects.toThrow();
});

/** Plays the part of Claude Code: `body` can use `prompt`, `send`, and `call`. */
const program = (body: string) => `
import { readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
const option = (name) => process.argv.find((arg) => arg.startsWith('--' + name + '='))?.slice(name.length + 3);
const send = (value) => console.log(JSON.stringify(value));
const { mcpServers } = JSON.parse(readFileSync(option('mcp-config'), 'utf8'));
const { url, headers } = mcpServers['gaf-console'];
const call = async (name, args) => {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  const { result } = await (await fetch(url, { method: 'POST', headers, body })).json();
  return result.content[0].text;
};
const permission = (tool_name, input) =>
  call(option('permission-prompt-tool').split('__')[2], { tool_name, input, tool_use_id: 't1' });
const finish = () => send({ type: 'result', is_error: false, usage: {} });
const say = (value) => send({ type: 'assistant', message: { content: [{ type: 'text', text: value }] } });
const prompt = await text(process.stdin);
${body}
`;

describe('the connector', () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'gaf-connector-'));
  });
  afterEach(() => rm(folder, { recursive: true, maxRetries: 5 }));

  async function start(body: string, more: Partial<AgentRequest> = {}) {
    const script = path.join(folder, 'claude.mjs');
    await writeFile(script, program(body));
    return connectClaude({
      programPath: script,
      env: process.env,
      cwd: folder,
      otherFolders: [folder],
      pluginPath: '/plugin',
      instructions: 'Line 1\nLine "2"',
      prompt: 'Héllo',
      tools: [],
      secretFiles: ['shared/**/config.json'],
      ask: () => Promise.resolve({ allow: true }),
      wrapCommand: (file, args) => [process.execPath, [file, ...args]],
      ...more,
    });
  }
  async function collect({ events }: AgentRun): Promise<AgentEvent[]> {
    const all: AgentEvent[] = [];
    for await (const event of events) all.push(event);
    return all;
  }
  const texts = (events: AgentEvent[]) =>
    events.flatMap((event) => (event.type === 'text' ? [event.text] : []));

  it('passes on the message, the instructions, and every option that keeps the user in control', async () => {
    const run = await start('say(prompt); say(JSON.stringify(process.argv.slice(2))); finish();', {
      conversationId: 'c1',
    });
    const [prompt, args = '[]'] = texts(await collect(run));
    expect(prompt).toBe('Héllo');
    const list = JSON.parse(args) as string[];
    expect(list).toEqual(
      expect.arrayContaining([
        '--permission-mode=default',
        '--permission-prompt-tool=mcp__gaf-console__ask_permission',
        '--strict-mcp-config',
        '--setting-sources=',
        '--settings={"permissions":{"deny":["Read(shared/**/config.json)"]}}',
        '--append-system-prompt=Line 1\nLine "2"',
        '--resume=c1',
      ]),
    );
    // The key isn't visible in the list of running programs, and doesn't stay on the disk.
    expect(args).not.toContain('Bearer');
    const config = list.find((arg) => arg.startsWith('--mcp-config='))?.slice(13) ?? '';
    expect(config).toContain('gaf-console-');
    expect(existsSync(config)).toBe(false);
  });

  it('asks before each change, and offers the app’s tools', async () => {
    const ask = vi.fn<AgentRequest['ask']>(({ tool }) =>
      Promise.resolve(tool === 'Write' ? { allow: true } : { allow: false, message: 'No' }),
    );
    const tool = {
      name: 'hello',
      description: 'Says hello',
      input: z.object({}),
      run: () => Promise.resolve('Hello from the app'),
    };
    const run = await start(
      `say(await permission('Write', { a: 1 })); say(await permission('Bash', {}));
       say(await call('hello', {})); finish();`,
      { ask, tools: [tool] },
    );
    const [first = '', second = '', third] = texts(await collect(run));
    expect(JSON.parse(first)).toEqual({ behavior: 'allow', updatedInput: { a: 1 } });
    expect(JSON.parse(second)).toEqual({ behavior: 'deny', message: 'No' });
    expect(third).toBe('Hello from the app');
    expect(ask.mock.calls[0]?.[0]).toMatchObject({ id: 't1', tool: 'Write', input: { a: 1 } });
  });

  it('stops while a question is open, and takes the question back', async () => {
    let signal: AbortSignal | undefined;
    const run = await start(`await permission('Bash', {}); say('Not stopped'); finish();`, {
      ask: (call) => {
        signal = call.signal;
        run.stop();
        return new Promise(() => {});
      },
    });
    await expect(collect(run)).rejects.toThrow('ended unexpectedly');
    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
  });

  it('ends a program that ignores the request to stop, with everything it started', async () => {
    const mark = path.join(folder, 'mark');
    const child = `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(mark)}, ''), 1500)`;
    const run = await start(
      `const { spawn } = await import('node:child_process');
       process.on('SIGINT', () => {});
       spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'ignore' });
       say('Started'); setInterval(() => {}, 1000);`,
    );
    const events = run.events[Symbol.asyncIterator]();
    expect(await events.next()).toMatchObject({ value: { text: 'Started' } });
    run.stop();
    run.kill();
    await expect(events.next()).rejects.toThrow('ended unexpectedly');
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(existsSync(mark)).toBe(false);
  });

  it('explains why Claude Code didn’t start or failed', async () => {
    const failed = await start(`console.error('Unknown option'); process.exit(1);`);
    await expect(collect(failed)).rejects.toThrow('Unknown option');
    const missing = await start('', { wrapCommand: () => [path.join(folder, 'missing'), []] });
    await expect(collect(missing)).rejects.toThrow('ENOENT');
  });

  it('starts nothing if it was stopped before', async () => {
    const run = await start(`(await import('node:fs')).writeFileSync('started', '');`);
    run.stop();
    expect(await collect(run)).toEqual([]);
    await expect(readFile(path.join(folder, 'started'))).rejects.toThrow('ENOENT');
  });
});
