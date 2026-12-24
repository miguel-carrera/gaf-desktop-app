#!/usr/bin/env node
/**
 * Partial update of project-config.yaml from JSON payload.
 * Include only keys to change (e.g. automation_runtime, automation_language, automations_library_dir).
 * local_filesystem is merged: only the paths in the payload change.
 */

const fs = require('fs');
const YAML = require('yaml');
const { loadJsonPayload } = require('./lib/load-payload.js');
const { PROJECT_CONFIG_PATH } = require('./config.js');

const ALLOWED_KEYS = ['version', 'description', 'automation_runtime', 'automation_language', 'automations_library_dir', 'local_filesystem'];
const LOCAL_FILESYSTEM_KEYS = ['inputs_path', 'outputs_path', 'env_values'];
// Folders with code or logs. Data never belongs there.
const RESERVED_FOLDERS = ['test', 'production', 'shared', 'logs', 'node_modules'];
const RUNTIME_VALUES = ['python', 'nodejs'];
const LANGUAGE_VALUES = ['python', 'javascript', 'typescript'];

/** The rules are the same for local_files in a task's manifest. See docs/operational-workflows.md, section 0. */
function validatePath(key, value) {
  const fail = (reason) => {
    throw new Error(`local_filesystem.${key} ${reason}, e.g. "work/{env}/input/{task_folder}"`);
  };
  if (typeof value !== 'string' || !value.trim()) fail('must be a folder');
  if (value === 'none') return;
  const parts = value.replace(/\/$/, '').split('/');
  if (/[\\:\p{Cc}]/u.test(value) || parts.some((part) => !part.trim() || part === '.' || part === '..')) {
    fail('must be relative to the automations library, with "/" and without ".."');
  }
  if (/[{}]/.test(value.replace(/\{[a-z][a-z0-9_]*\}/g, ''))) fail('has a placeholder that is not like {client_id}');
  if (parts[0].includes('{') || parts[0].startsWith('.') || RESERVED_FOLDERS.includes(parts[0].toLowerCase())) {
    fail('must start with a folder for data, not with code, logs, or a placeholder');
  }
}

function validateLocalFilesystem(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('local_filesystem must be an object');
  const unknown = Object.keys(value).filter((k) => !LOCAL_FILESYSTEM_KEYS.includes(k));
  if (unknown.length) {
    throw new Error('Unknown local_filesystem keys: ' + unknown.join(', ') + '. Allowed: ' + LOCAL_FILESYSTEM_KEYS.join(', '));
  }
  for (const key of ['inputs_path', 'outputs_path']) {
    if (value[key] !== undefined) validatePath(key, value[key]);
  }
  if (value.env_values !== undefined) {
    const { test, production, ...rest } = value.env_values || {};
    const isName = (name) => typeof name === 'string' && /^[A-Za-z0-9][\w-]*$/.test(name);
    if (!isName(test) || !isName(production) || Object.keys(rest).length) {
      throw new Error('local_filesystem.env_values must be like { "test": "Test", "production": "Production" }');
    }
  }
}

function validatePayload(payload) {
  if (payload.local_filesystem !== undefined) validateLocalFilesystem(payload.local_filesystem);
  if (payload.automations_library_dir !== undefined) {
    const dir = payload.automations_library_dir;
    if (typeof dir !== 'string' || !dir.trim() || /[\\/]/.test(dir) || dir.trim() === '.' || dir.trim() === '..') {
      throw new Error('automations_library_dir must be a folder name (no path separators), e.g. "gaf-automations-library"');
    }
  }
  if (payload.automation_runtime !== undefined && !RUNTIME_VALUES.includes(payload.automation_runtime)) {
    throw new Error('automation_runtime must be one of: ' + RUNTIME_VALUES.join(', '));
  }
  if (payload.automation_language !== undefined && !LANGUAGE_VALUES.includes(payload.automation_language)) {
    throw new Error('automation_language must be one of: ' + LANGUAGE_VALUES.join(', '));
  }
  const unknown = Object.keys(payload).filter((k) => !ALLOWED_KEYS.includes(k));
  if (unknown.length) {
    throw new Error('Unknown keys: ' + unknown.join(', ') + '. Allowed: ' + ALLOWED_KEYS.join(', '));
  }
}

function updateProjectConfig(payload) {
  if (!Object.keys(payload).length) {
    throw new Error('Payload must include at least one key to update.');
  }
  validatePayload(payload);

  if (!fs.existsSync(PROJECT_CONFIG_PATH)) {
    throw new Error('project-config.yaml not found: ' + PROJECT_CONFIG_PATH);
  }

  const config = YAML.parse(fs.readFileSync(PROJECT_CONFIG_PATH, 'utf8'));
  for (const key of ALLOWED_KEYS) {
    if (payload[key] === undefined) continue;
    if (key === 'local_filesystem') {
      // The example shows the old paths, so it goes when they change.
      const { example, ...current } = config.local_filesystem || {};
      config.local_filesystem = { path_base: 'automations-library-root', ...current, ...payload.local_filesystem };
    } else {
      config[key] = payload[key];
    }
  }

  fs.writeFileSync(PROJECT_CONFIG_PATH, YAML.stringify(config, { lineWidth: 0 }), 'utf8');
  return { path: PROJECT_CONFIG_PATH, updatedKeys: Object.keys(payload) };
}

function main() {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: node update-project-config.js <project-config-payload.json>');
    console.error('Example: { "automation_runtime": "nodejs", "automation_language": "javascript", "automations_library_dir": "gaf-automations-library" }');
    process.exit(1);
  }

  try {
    const payload = loadJsonPayload(inputPath);
    const result = updateProjectConfig(payload);
    console.log('Updated project-config keys:', result.updatedKeys.join(', '));
    console.log('Path:', result.path);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { updateProjectConfig };
