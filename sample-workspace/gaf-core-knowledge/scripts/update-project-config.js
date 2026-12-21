#!/usr/bin/env node
/**
 * Partial update of project-config.yaml from JSON payload.
 * Include only keys to change (e.g. automation_runtime, automation_language, automations_library_dir).
 */

const fs = require('fs');
const YAML = require('yaml');
const { loadJsonPayload } = require('./lib/load-payload.js');
const { PROJECT_CONFIG_PATH } = require('./config.js');

const ALLOWED_KEYS = ['version', 'description', 'automation_runtime', 'automation_language', 'automations_library_dir'];
const RUNTIME_VALUES = ['python', 'nodejs'];
const LANGUAGE_VALUES = ['python', 'javascript', 'typescript'];

function validatePayload(payload) {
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
    if (payload[key] !== undefined) config[key] = payload[key];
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
