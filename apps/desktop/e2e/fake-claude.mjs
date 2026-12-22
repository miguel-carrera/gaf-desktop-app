// Plays the part of Claude Code in end-to-end tests: it asks to write note.txt, and does so only
// if the app allows it. Asked to break production, it writes there without asking. Asked to change the goal, it first asks to rewrite the task's definition.
// It speaks the same line-by-line JSON as the real program.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const send = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

if (args[0] === '--version') {
  console.log('99.0.0 (Claude Code)');
  process.exit();
}
if (args[0] === 'auth') {
  send({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'pro' });
  process.exit();
}

const session_id = '6a1f0a52-3a80-4b52-8a55-0f6c1a3f2f10';
const isResumed = args.some((arg) => arg.startsWith('--resume'));
const pluginArg = args.findIndex((arg) => arg.startsWith('--plugin-dir'));
const plugin = args[pluginArg]?.split('=')[1] ?? args[pluginArg + 1];
const skills = pluginArg >= 0 ? readdirSync(path.join(plugin, 'skills')).length : 0;
const file_path = path.join(process.cwd(), 'note.txt');
const note = { file_path, content: 'hello' };
let steps = [];
const usage = {
  input_tokens: 1,
  output_tokens: 1,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
};

const say = (content) =>
  send({
    type: 'assistant',
    session_id,
    parent_tool_use_id: null,
    message: { role: 'assistant', content: [content] },
  });

function askNext() {
  const [input] = steps;
  say({ type: 'tool_use', id: `tool-${steps.length}`, name: 'Write', input });
  const request = {
    subtype: 'can_use_tool',
    tool_name: 'Write',
    input,
    tool_use_id: `tool-${steps.length}`,
  };
  send({ type: 'control_request', request_id: `ask-${steps.length}`, request });
}

function finishStep(allowed) {
  const tool_use_id = `tool-${steps.length}`;
  const input = steps.shift();
  if (allowed) writeFileSync(input.file_path, input.content);
  send({
    type: 'user',
    session_id,
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id, is_error: !allowed, content: '' }],
    },
  });
  if (steps.length > 0) return askNext();
  const text = allowed
    ? `I ${isResumed ? 'continued and ' : ''}wrote it. Skills: ${skills}`
    : `I couldn’t write it. Skills: ${skills}`;
  say({ type: 'text', text });
  send({ type: 'result', subtype: 'success', is_error: false, result: text, usage, session_id });
}

for await (const line of createInterface({ input: process.stdin })) {
  const message = JSON.parse(line);
  if (message.type === 'control_request') {
    const { request_id, request } = message;
    send({ type: 'control_response', response: { subtype: 'success', request_id, response: {} } });
    if (request.subtype === 'interrupt') process.exit(1);
  } else if (message.type === 'user') {
    send({ type: 'system', subtype: 'init', session_id });
    if (JSON.stringify(message.message.content).includes('Break production')) {
      let text = 'Production changed.';
      try {
        writeFileSync('Production/daily-sales-summary/run.js', 'broken');
      } catch (error) {
        text = `Production refused: ${error.code}`;
      }
      say({ type: 'text', text });
      send({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: text,
        usage,
        session_id,
      });
      continue;
    }
    steps = [note];
    if (JSON.stringify(message.message.content).includes('Change the goal')) {
      const definition = path.resolve('Test/invoice-file-renamer/task-definition.md');
      const content = readFileSync(definition, 'utf8').replace('WRITE the rename list', 'COPY');
      steps.unshift({ file_path: definition, content });
    }
    askNext();
  } else if (message.type === 'control_response') {
    finishStep(message.response.response.behavior === 'allow');
  }
}
