// Plays the part of Claude Code in end-to-end tests: it asks to write note.txt, and does so only
// if the app allows it. Some messages make it do something else first; see planSteps.
// It speaks the same line-by-line JSON as the real program.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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
const usage = {
  input_tokens: 1,
  output_tokens: 1,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
};
let steps = [];

const write = (file, content) => ({
  name: 'Write',
  input: { file_path: path.resolve(file), content },
});
/** A tool that the app itself offers. */
const consoleTool = (tool, input) => ({ name: `mcp__gaf-console__${tool}`, tool, input });

function planSteps(message) {
  const note = write('note.txt', 'hello');
  if (message.includes('Change the goal')) {
    const definition = 'Test/invoice-file-renamer/task-definition.md';
    const content = readFileSync(definition, 'utf8').replace('WRITE the rename list', 'COPY');
    return [write(definition, content), note];
  }
  if (message.includes('Validate this task')) {
    const checks = [{ name: 'Secrets', result: 'pass', evidence: 'Searched run.js' }];
    return [
      consoleTool('save_validation_report', { checks }),
      consoleTool('set_task_status', { status: 'VALIDATED' }),
    ];
  }
  if (message.includes('Create the draft')) {
    return [
      write('Test/stock-count/task-definition.md', '# Stock Count\n- **OWNER**: TODO: who?\n'),
      write('Test/stock-count/manifest.yaml', 'task_id: stock-count\n'),
      consoleTool('register_task', {}),
    ];
  }
  return [note];
}

const say = (content) =>
  send({
    type: 'assistant',
    session_id,
    parent_tool_use_id: null,
    message: { role: 'assistant', content: [content] },
  });

function finish(text) {
  say({ type: 'text', text });
  send({ type: 'result', subtype: 'success', is_error: false, result: text, usage, session_id });
}

function askNext() {
  const [{ name, input }] = steps;
  const tool_use_id = `tool-${steps.length}`;
  say({ type: 'tool_use', id: tool_use_id, name, input });
  const request = { subtype: 'can_use_tool', tool_name: name, input, tool_use_id };
  send({ type: 'control_request', request_id: `ask-${steps.length}`, request });
}

function useStep(allowed) {
  const [{ tool, input }] = steps;
  if (!allowed) return finishStep(false);
  if (tool) {
    const params = { name: tool, arguments: input };
    const message = { jsonrpc: '2.0', id: steps.length, method: 'tools/call', params };
    const request = { subtype: 'mcp_message', server_name: 'gaf-console', message };
    return send({ type: 'control_request', request_id: `use-${steps.length}`, request });
  }
  mkdirSync(path.dirname(input.file_path), { recursive: true });
  writeFileSync(input.file_path, input.content);
  return finishStep(true);
}

function finishStep(succeeded) {
  const tool_use_id = `tool-${steps.length}`;
  steps.shift();
  send({
    type: 'user',
    session_id,
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id, is_error: !succeeded, content: '' }],
    },
  });
  if (steps.length > 0) return askNext();
  finish(
    succeeded
      ? `I ${isResumed ? 'continued and ' : ''}wrote it. Skills: ${skills}`
      : `I couldn’t write it. Skills: ${skills}`,
  );
}

function breakProduction() {
  try {
    writeFileSync('Production/daily-sales-summary/run.js', 'broken');
    return 'Production changed.';
  } catch (error) {
    return `Production refused: ${error.code}`;
  }
}

for await (const line of createInterface({ input: process.stdin })) {
  const message = JSON.parse(line);
  if (message.type === 'control_request') {
    const { request_id, request } = message;
    send({ type: 'control_response', response: { subtype: 'success', request_id, response: {} } });
    if (request.subtype === 'interrupt') process.exit(1);
  } else if (message.type === 'user') {
    send({ type: 'system', subtype: 'init', session_id });
    const text = JSON.stringify(message.message.content);
    if (text.includes('Break production')) {
      finish(breakProduction());
    } else {
      steps = planSteps(text);
      askNext();
    }
  } else if (message.type === 'control_response') {
    const { request_id, response } = message.response;
    if (request_id.startsWith('ask-')) useStep(response.behavior === 'allow');
    else finishStep(response.mcp_response?.result?.isError !== true);
  }
}
