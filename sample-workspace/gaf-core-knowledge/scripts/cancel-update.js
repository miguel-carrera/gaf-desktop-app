#!/usr/bin/env node
/**
 * Give up an update of a deployed task: the catalog describes the live version again.
 * Values such as the version and the owner are taken from Production/<task_id>. No task file changes.
 * See docs/operational-workflows.md §3 (Improve an Automation).
 */

const path = require('path');
const fs = require('fs');
const YAML = require('yaml');
const { AUTOMATIONS_LIBRARY_PATH } = require('./config.js');
const { registerOrUpdateTask, getCatalogEntry, findProduction } = require('./register-task.js');
const { readTaskDefinitionField } = require('./lib/task-definition.js');

/** Catalog fields that an update can change, by their name in task-definition.md. */
const DEFINITION_FIELDS = {
  owner: 'OWNER',
  complexity_tier: 'COMPLEXITY_TIER',
  trigger: 'TRIGGER',
  business_goal: 'BUSINESS_GOAL',
  success_metric: 'SUCCESS_METRIC',
};

function stop(message) {
  console.error('Nothing was changed. ' + message);
  process.exit(1);
}

/** The dependencies in a manifest, in the shorter form that the catalog uses. */
function readDependencies(manifestPath) {
  if (!fs.existsSync(manifestPath)) return {};
  const manifest = YAML.parse(fs.readFileSync(manifestPath, 'utf8')) || {};
  const result = {};
  if (Array.isArray(manifest.shared_dependencies)) {
    result.shared_dependencies = manifest.shared_dependencies.map(({ name, folder }) => ({ name, folder }));
  }
  if (Array.isArray(manifest.storage_dependencies)) {
    result.storage_dependencies = manifest.storage_dependencies.map(({ storage_id, access }) => ({ storage_id, access }));
  }
  return result;
}

function main() {
  const taskId = process.argv[2];
  if (!taskId) {
    console.error('Usage: node cancel-update.js <task_id>');
    process.exit(1);
  }

  const entry = getCatalogEntry(taskId);
  if (!entry) stop('The task is not registered: ' + taskId);
  // An update that started before the catalog had this record is found in the Production folder.
  const production = entry.production || findProduction(taskId, entry);
  if (production?.status !== 'ACTIVE') stop('There is no live version of ' + taskId + '.');
  if (entry.status === 'ACTIVE' || entry.status === 'DEPRECATED') stop('The task has no update in progress.');

  const folder = path.join(AUTOMATIONS_LIBRARY_PATH, production.location);
  if (!fs.existsSync(folder)) stop('The live version is missing: ' + folder);

  const payload = {
    task_id: taskId,
    status: 'ACTIVE',
    environment: 'production',
    version: production.version,
    location: production.location,
    ...readDependencies(path.join(folder, 'manifest.yaml')),
  };
  for (const [key, field] of Object.entries(DEFINITION_FIELDS)) {
    payload[key] = readTaskDefinitionField(path.join(folder, 'task-definition.md'), field);
  }
  registerOrUpdateTask(payload, { addIfNew: false, production });

  console.log('Cancelled the update of ' + taskId + '. Version ' + production.version + ' is still live.');
  console.log('Test/' + taskId + ' still has the changes. If the next update should not start from them, replace it with a copy of ' + production.location + ' first.');
}

main();
