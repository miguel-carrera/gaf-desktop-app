// Plays the part of Claude Code in end-to-end tests: it asks to write note.txt, and does so only
// if the app allows it. Some messages make it do something else first; see planSteps.
// It writes the same line-by-line JSON as the real program, and asks the app in the same way.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { text } from 'node:stream/consumers';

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
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const isResumed = option('resume') !== undefined;
const skills = readdirSync(path.join(option('plugin-dir'), 'skills')).length;
const { url, headers } = JSON.parse(readFileSync(option('mcp-config'), 'utf8')).mcpServers[
  'gaf-console'
];
const usage = {
  input_tokens: 1,
  output_tokens: 1,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
};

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

/** Uses a tool of the app, and returns its answer. */
async function callApp(name, input) {
  const params = { name, arguments: input };
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params });
  const response = await fetch(url, { method: 'POST', headers, body });
  const { result } = await response.json();
  return { text: result.content[0].text, succeeded: !result.isError };
}

/** Asks for permission, and then does the step. Returns whether it worked. */
async function useStep({ name, tool, input }, tool_use_id) {
  const question = { tool_name: name, input, tool_use_id };
  const answer = await callApp(option('permission-prompt-tool').split('__')[2], question);
  if (JSON.parse(answer.text).behavior !== 'allow') return false;
  if (tool) return (await callApp(tool, input)).succeeded;
  mkdirSync(path.dirname(input.file_path), { recursive: true });
  writeFileSync(input.file_path, input.content);
  return true;
}

async function useSteps(steps) {
  let succeeded = false;
  for (const [index, step] of steps.entries()) {
    const id = `tool-${index}`;
    say({ type: 'tool_use', id, name: step.name, input: step.input });
    succeeded = await useStep(step, id);
    send({
      type: 'user',
      session_id,
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: id, is_error: !succeeded, content: '' }],
      },
    });
  }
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

const message = await text(process.stdin);
send({ type: 'system', subtype: 'init', session_id });
if (message.includes('Break production')) finish(breakProduction());
else await useSteps(planSteps(message));
