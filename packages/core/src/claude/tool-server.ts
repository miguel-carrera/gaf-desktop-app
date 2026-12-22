import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import type { AgentTool } from '../sessions/connector';

/** A tool that also learns when the caller has gone. */
export interface ServedTool extends Omit<AgentTool, 'run'> {
  run: (input: Record<string, unknown>, signal: AbortSignal) => Promise<string>;
}

export interface ToolServer {
  url: string;
  /** Must be sent with every request, so that other programs can't use the tools. */
  authorization: string;
  close: () => void;
}

const MAX_BODY = 50 * 1024 * 1024;

const messageSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).default({}),
});

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('The request is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function callTool(
  tools: ServedTool[],
  params: Record<string, unknown>,
  signal: AbortSignal,
): Promise<object> {
  const answer = (text: string, isError = false) => ({
    content: [{ type: 'text', text }],
    isError,
  });
  const tool = tools.find(({ name }) => name === params['name']);
  if (!tool) return answer('This tool doesn’t exist.', true);
  const input = tool.input.safeParse(params['arguments'] ?? {});
  if (!input.success) return answer(z.prettifyError(input.error), true);
  try {
    return answer(await tool.run(input.data, signal));
  } catch (error) {
    return answer(error instanceof Error ? error.message : String(error), true);
  }
}

/**
 * Offers tools to a program on this computer, with the Model Context Protocol over HTTP. It only
 * has the few parts of the protocol that a list of tools needs.
 */
export async function startToolServer(name: string, tools: ServedTool[]): Promise<ToolServer> {
  const authorization = `Bearer ${randomBytes(32).toString('hex')}`;
  const isAllowed = (value = '') => {
    const [given, expected] = [Buffer.from(value), Buffer.from(authorization)];
    return given.length === expected.length && timingSafeEqual(given, expected);
  };

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!isAllowed(request.headers.authorization)) return void response.writeHead(401).end();
    if (request.method !== 'POST') return void response.writeHead(405).end();
    const abort = new AbortController();
    response.on('close', () => {
      if (!response.writableEnded) abort.abort();
    });

    const parsed = messageSchema.safeParse(JSON.parse(await readBody(request)));
    if (!parsed.success) return void response.writeHead(400).end();
    const { id, method, params } = parsed.data;
    // Notifications don't get an answer.
    if (id === undefined) return void response.writeHead(202).end();

    const send = (content: object) => {
      if (response.destroyed) return;
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', id, ...content }));
    };
    switch (method) {
      case 'initialize':
        return send({
          result: {
            protocolVersion: params['protocolVersion'],
            capabilities: { tools: {} },
            serverInfo: { name, version: '1.0.0' },
          },
        });
      case 'ping':
        return send({ result: {} });
      case 'tools/list':
        return send({
          result: {
            tools: tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              inputSchema: z.toJSONSchema(tool.input, { io: 'input' }),
            })),
          },
        });
      case 'tools/call':
        return send({ result: await callTool(tools, params, abort.signal) });
      default:
        return send({ error: { code: -32601, message: 'Method not found' } });
    }
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(400);
      response.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    // Only programs on this computer can reach this address.
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    authorization,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
