#!/usr/bin/env node
/**
 * Add or update a task in the task-registry (task-catalog.yaml).
 * Pass task data as a JSON file. For a new task, all required fields are needed.
 * For an existing task_id, only include fields you want to update (partial data).
 * When status is included, STATUS in the task's task-definition.md is updated too.
 *
 * status, version, environment, and location describe the version that is being worked on. What is
 * live is in the entry's `production` record, which only deploy-task.js writes. It stays the same
 * while an update is in progress.
 * See docs/operational-workflows.md §1 (Register) and §4 (Deploy) for the full process.
 */

const path = require('path');
const fs = require('fs');
const YAML = require('yaml');
const {
  TASK_CATALOG_PATH,
  AUTOMATIONS_LIBRARY_PATH,
  AUTOMATIONS_LIBRARY,
} = require('./config.js');
const {
  setTaskDefinitionStatus,
  readTaskDefinitionField,
  readTaskDefinitionVersion,
} = require('./lib/task-definition.js');

const { TEST_DIR, PRODUCTION_DIR } = AUTOMATIONS_LIBRARY;

/** Statuses where task code lives under Test/ until deploy-task.js promotes to Production/. */
const TEST_LIFECYCLE_STATUSES = new Set(['DRAFT', 'IN_DEVELOPMENT', 'APPROVED', 'VALIDATED']);

function formatLocation(prefix, taskId) {
  return `${prefix}/${taskId}`.replace(/\\/g, '/');
}

/** Default catalog location from environment (test -> Test/, production -> Production/). */
function defaultLocation(taskId, environment) {
  const env = String(environment || 'test').trim().toLowerCase();
  const prefix = env === 'production' ? PRODUCTION_DIR : TEST_DIR;
  return formatLocation(prefix, taskId);
}

/** When only one task folder exists on disk, use it as the catalog location. */
function detectLocationFromFilesystem(taskId) {
  const testPath = path.join(AUTOMATIONS_LIBRARY_PATH, TEST_DIR, taskId);
  const prodPath = path.join(AUTOMATIONS_LIBRARY_PATH, PRODUCTION_DIR, taskId);
  const inTest = fs.existsSync(testPath);
  const inProd = fs.existsSync(prodPath);
  if (inTest && !inProd) return formatLocation(TEST_DIR, taskId);
  if (inProd && !inTest) return formatLocation(PRODUCTION_DIR, taskId);
  return null;
}

function resolveLocation(taskId, payload, existing) {
  if (payload.location !== undefined && payload.location !== null) {
    return String(payload.location).replace(/\\/g, '/');
  }

  const status = payload.status !== undefined ? payload.status : existing?.status;
  const environment = payload.environment !== undefined ? payload.environment : existing?.environment;

  // Pre-deploy lifecycle: always catalog Test/ regardless of environment field.
  if (status && TEST_LIFECYCLE_STATUSES.has(status)) {
    return formatLocation(TEST_DIR, taskId);
  }

  const fromFilesystem = detectLocationFromFilesystem(taskId);
  if (fromFilesystem) {
    return fromFilesystem;
  }

  // Partial update with no lifecycle or environment change: keep existing location.
  if (
    existing?.location &&
    payload.environment === undefined &&
    payload.status === undefined
  ) {
    return existing.location;
  }

  return defaultLocation(taskId, environment);
}

const ALL_FIELDS = [
  'task_id',
  'name',
  'version',
  'status',
  'complexity_tier',
  'owner',
  'trigger',
  'environment',
  'registered_at',
  'location',
  'shared_dependencies',
  'storage_dependencies',
  'business_goal',
  'success_metric',
];

const REQUIRED_FOR_NEW = [
  'task_id',
  'name',
  'version',
  'status',
  'complexity_tier',
  'owner',
  'trigger',
  'environment',
  'business_goal',
  'success_metric',
];

const STATUS_VALUES = ['DRAFT', 'APPROVED', 'IN_DEVELOPMENT', 'VALIDATED', 'ACTIVE', 'DEPRECATED'];

function loadTaskPayload(inputPath) {
  const absPath = path.isAbsolute(inputPath) ? inputPath : path.resolve(process.cwd(), inputPath);
  if (!fs.existsSync(absPath)) {
    console.error('Task payload file not found:', absPath);
    process.exit(1);
  }
  const raw = fs.readFileSync(absPath, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (e) {
    console.error('Invalid JSON in task payload file:', e.message);
    process.exit(1);
  }
}

function validatePayloadForNew(payload) {
  const missing = REQUIRED_FOR_NEW.filter((f) => payload[f] === undefined || payload[f] === null || (typeof payload[f] === 'string' && !payload[f].trim()));
  if (missing.length) {
    console.error('Missing required fields for new task:', missing.join(', '));
    process.exit(1);
  }
  validatePayloadFields(payload);
}

function validatePayloadFields(payload) {
  if (payload.production !== undefined) {
    console.error('production is written by deploy-task.js and can\'t be set here.');
    process.exit(1);
  }
  if (payload.status !== undefined && !STATUS_VALUES.includes(payload.status)) {
    console.error('status must be one of:', STATUS_VALUES.join(', '));
    process.exit(1);
  }
  if (payload.shared_dependencies !== undefined && !Array.isArray(payload.shared_dependencies)) {
    console.error('shared_dependencies must be an array of { name, folder }');
    process.exit(1);
  }
  if (payload.storage_dependencies !== undefined && !Array.isArray(payload.storage_dependencies)) {
    console.error('storage_dependencies must be an array of { storage_id, access }');
    process.exit(1);
  }
}

function buildEntry(payload) {
  const taskId = payload.task_id;
  const location = resolveLocation(taskId, payload, null);
  const registeredAt = payload.registered_at || new Date().toISOString();

  return {
    task_id: taskId,
    name: payload.name,
    version: payload.version,
    status: payload.status,
    complexity_tier: payload.complexity_tier,
    owner: payload.owner,
    trigger: payload.trigger,
    environment: payload.environment,
    registered_at: registeredAt,
    location,
    shared_dependencies: payload.shared_dependencies,
    storage_dependencies: payload.storage_dependencies,
    business_goal: payload.business_goal,
    success_metric: payload.success_metric,
  };
}

function mergeIntoEntry(existing, payload) {
  const merged = { ...existing };
  for (const key of ALL_FIELDS) {
    if (payload[key] !== undefined) {
      merged[key] = payload[key];
    }
  }
  merged.task_id = existing.task_id;
  merged.location = resolveLocation(existing.task_id, payload, existing);
  return merged;
}

/** A task's entry in the catalog, or undefined when the task is not registered. */
function getCatalogEntry(taskId) {
  const catalog = YAML.parse(fs.readFileSync(TASK_CATALOG_PATH, 'utf8'));
  return catalog?.registered_tasks?.[taskId];
}

/** Status of a task in the catalog, or undefined when the task is not registered. */
function getCatalogStatus(taskId) {
  return getCatalogEntry(taskId)?.status;
}

/**
 * The production record for an entry that has none, because it was deployed before the catalog kept
 * one. Taken from the Production folder, which is what runs.
 */
function findProduction(taskId, entry) {
  const location = formatLocation(PRODUCTION_DIR, taskId);
  const folder = path.join(AUTOMATIONS_LIBRARY_PATH, location);
  if (!fs.existsSync(folder)) return undefined;
  const taskDefPath = path.join(folder, 'task-definition.md');
  const status =
    readTaskDefinitionField(taskDefPath, 'STATUS') ||
    (entry?.environment === 'production' ? entry.status : undefined);
  if (status !== 'ACTIVE' && status !== 'DEPRECATED') return undefined;
  return { status, version: readTaskDefinitionVersion(taskDefPath) || entry?.version, location };
}

/** Path of the task-definition.md in the task's folder, or null if there is none (yet). */
function findTaskDefinition(location) {
  const taskDefPath = path.resolve(AUTOMATIONS_LIBRARY_PATH, location, 'task-definition.md');
  const relative = path.relative(AUTOMATIONS_LIBRARY_PATH, taskDefPath);
  // Never write outside the automations library, whatever location says.
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return fs.existsSync(taskDefPath) ? taskDefPath : null;
}

/**
 * Add or update a task in the catalog from a payload object.
 * @param {object} payload - Task data (full for new, partial for update).
 * @param {{ addIfNew?: boolean, production?: object }} options - addIfNew: if false, do nothing when task_id is not in catalog (default true). production: the record of what is live; only for deploy-task.js and cancel-update.js.
 * @returns {{ updated: boolean, taskId: string, isUpdate?: boolean, updatedDefinition?: string }} - updated: whether the catalog was written; taskId: the task_id; isUpdate: true if existing task was updated; updatedDefinition: the task-definition.md whose STATUS changed, if any.
 */
function registerOrUpdateTask(payload, options = {}) {
  const { addIfNew = true, production } = options;
  const taskId = payload.task_id && typeof payload.task_id === 'string' ? payload.task_id.trim() : null;
  if (!taskId) {
    throw new Error('Payload must include task_id (string).');
  }

  if (!fs.existsSync(TASK_CATALOG_PATH)) {
    throw new Error('Task catalog not found: ' + TASK_CATALOG_PATH);
  }

  const catalogRaw = fs.readFileSync(TASK_CATALOG_PATH, 'utf8');
  const catalog = YAML.parse(catalogRaw);
  if (!catalog.registered_tasks || typeof catalog.registered_tasks !== 'object') {
    catalog.registered_tasks = {};
  }

  const isUpdate = !!catalog.registered_tasks[taskId];

  if (isUpdate) {
    validatePayloadFields(payload);
    const existing = catalog.registered_tasks[taskId];
    if (payload.status === 'ACTIVE' && existing.status !== 'ACTIVE' && !production) {
      console.error('A task becomes ACTIVE only by deploying it: node scripts/deploy-task.js ' + taskId);
      console.error('To give up an update of a deployed task: node scripts/cancel-update.js ' + taskId);
      process.exit(1);
    }
    const entry = mergeIntoEntry(existing, payload);
    // Before the status changes, so that starting an update can't lose what is live.
    entry.production = production || existing.production || findProduction(taskId, existing);
    if (TEST_LIFECYCLE_STATUSES.has(payload.status) && payload.environment === undefined) {
      entry.environment = 'test';
    }
    if (payload.status === 'DEPRECATED' && entry.production) {
      // Retires the live version, also in the middle of an update.
      entry.production = { ...entry.production, status: 'DEPRECATED' };
      entry.version = entry.production.version;
      entry.environment = 'production';
      entry.location = entry.production.location;
    }
    catalog.registered_tasks[taskId] = entry;
  } else if (!addIfNew) {
    return { updated: false, taskId, isUpdate: false };
  } else {
    validatePayloadForNew(payload);
    const entry = buildEntry(payload);
    entry.production = production || findProduction(taskId, entry);
    catalog.registered_tasks[taskId] = entry;
  }

  // Before the catalog, so that a definition that can't be written leaves both files unchanged.
  let updatedDefinition;
  if (payload.status !== undefined) {
    const taskDefPath = findTaskDefinition(catalog.registered_tasks[taskId].location);
    if (taskDefPath && setTaskDefinitionStatus(taskDefPath, payload.status)) {
      updatedDefinition = taskDefPath;
    }
  }

  catalog.last_updated = new Date().toISOString();
  const newYaml = YAML.stringify(catalog, { lineWidth: 0 });
  fs.writeFileSync(TASK_CATALOG_PATH, newYaml, 'utf8');
  return { updated: true, taskId, isUpdate, updatedDefinition };
}

function main() {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: node register-task.js <task-payload.json>');
    console.error('');
    console.error('New task: include task_id and all required fields (name, version, status, etc.).');
    console.error('Update: include task_id plus only the fields you want to change (partial data).');
    console.error('');
    console.error('Example (new task, test):');
    console.error('  { "task_id": "my-task", "name": "My Task", "version": "1.0.0", "status": "DRAFT", "environment": "test", ... }');
    console.error('Example (update):');
    console.error('  { "task_id": "my-task", "version": "1.1.0", "status": "IN_DEVELOPMENT" }');
    console.error('');
    console.error('Task catalog:', TASK_CATALOG_PATH);
    process.exit(1);
  }

  if (!fs.existsSync(TASK_CATALOG_PATH)) {
    console.error('Task catalog not found:', TASK_CATALOG_PATH);
    process.exit(1);
  }

  const payload = loadTaskPayload(inputPath);
  const result = registerOrUpdateTask(payload);
  console.log(result.isUpdate ? 'Updated task:' : 'Registered task:', result.taskId);
  console.log('Catalog:', TASK_CATALOG_PATH);
  if (result.updatedDefinition) console.log('Updated STATUS in:', result.updatedDefinition);
}

if (require.main === module) {
  main();
}

module.exports = {
  registerOrUpdateTask,
  getCatalogEntry,
  findProduction,
  getCatalogStatus,
  resolveLocation,
  defaultLocation,
  detectLocationFromFilesystem,
  TEST_LIFECYCLE_STATUSES,
};
