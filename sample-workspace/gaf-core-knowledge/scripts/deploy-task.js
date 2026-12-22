#!/usr/bin/env node
/**
 * Deploy a validated task from Test to Production.
 * The task must have status VALIDATED in task-registry/task-catalog.yaml.
 * 1. Copies the task folder from Test/ to Production/
 * 2. Sets STATUS to ACTIVE in task-definition.md
 * 3. Updates the task entry in task-registry/task-catalog.yaml (status ACTIVE, environment production),
 *    and its production record: the version that is live, and since when
 * See docs/operational-workflows.md §4 (Deploy to Production).
 */

const path = require('path');
const fs = require('fs');
const YAML = require('yaml');
const {
  AUTOMATIONS_LIBRARY_PATH,
  AUTOMATIONS_LIBRARY,
} = require('./config.js');
const { registerOrUpdateTask, getCatalogEntry } = require('./register-task.js');
const { setTaskDefinitionStatus, readTaskDefinitionVersion } = require('./lib/task-definition.js');

const { TEST_DIR, PRODUCTION_DIR, SHARED_DIR } = AUTOMATIONS_LIBRARY;

/** Published library folder name ends with _v<n.n.n> */
const PUBLISHED_VERSION_REGEX = /_v\d+\.\d+\.\d+$/;

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      copyRecursive(path.join(src, name), path.join(dest, name));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

/**
 * Returns folder paths (relative to shared/) that are development libraries (not published).
 * Published = folder name ends with _v<n.n.n>. Dev = no version suffix.
 */
function getUnpublishedSharedDependencies(taskDir) {
  const manifestPath = path.join(taskDir, 'manifest.yaml');
  if (!fs.existsSync(manifestPath)) return [];
  const raw = fs.readFileSync(manifestPath, 'utf8');
  const manifest = YAML.parse(raw);
  const deps = manifest && manifest.shared_dependencies;
  if (!Array.isArray(deps) || deps.length === 0) return [];

  const sharedRoot = path.join(AUTOMATIONS_LIBRARY_PATH, SHARED_DIR);
  const unpublished = [];
  for (const dep of deps) {
    const folder = dep.folder || dep.name;
    if (!folder || typeof folder !== 'string') continue;
    const absPath = path.join(sharedRoot, folder);
    if (!fs.existsSync(absPath)) continue;
    const folderName = path.basename(folder);
    if (!PUBLISHED_VERSION_REGEX.test(folderName)) {
      unpublished.push(folder);
    }
  }
  return unpublished;
}

function main() {
  const taskId = process.argv[2];
  if (!taskId) {
    console.error('Usage: node deploy-task.js <task_id>');
    console.error('Example: node deploy-task.js my-task');
    console.error('');
    console.error('Source: ' + path.join(AUTOMATIONS_LIBRARY_PATH, TEST_DIR, '<task_id>'));
    console.error('Destination: ' + path.join(AUTOMATIONS_LIBRARY_PATH, PRODUCTION_DIR, '<task_id>'));
    process.exit(1);
  }

  const srcDir = path.join(AUTOMATIONS_LIBRARY_PATH, TEST_DIR, taskId);
  const destDir = path.join(AUTOMATIONS_LIBRARY_PATH, PRODUCTION_DIR, taskId);

  if (!fs.existsSync(AUTOMATIONS_LIBRARY_PATH)) {
    console.error('Automations library not found:', AUTOMATIONS_LIBRARY_PATH);
    process.exit(1);
  }
  if (!fs.existsSync(srcDir)) {
    console.error('Test task folder not found:', srcDir);
    process.exit(1);
  }

  const entry = getCatalogEntry(taskId);
  const status = entry?.status;
  if (status !== 'VALIDATED') {
    console.error(
      'Deploy aborted. The task must have status VALIDATED in the task catalog, but ' +
      (status ? 'its status is ' + status + '.' : 'it is not registered.')
    );
    console.error('After Phase 3 validation passes, set the status with: node scripts/register-task.js <task-payload.json>');
    console.error('  { "task_id": "' + taskId + '", "status": "VALIDATED" }');
    process.exit(1);
  }

  const unpublished = getUnpublishedSharedDependencies(srcDir);
  if (unpublished.length > 0) {
    console.error('Deploy aborted. The following shared libraries are in development (not published).');
    console.error('Production tasks must use only published libraries (folder name must end with _v<n.n.n>).');
    console.error('Publish them with: node scripts/publish-library.js <category> <library_name> [major|minor|patch]');
    console.error('');
    console.error('Unpublished shared dependencies:');
    unpublished.forEach((f) => console.error('  -', f));
    console.error('');
    console.error('After publishing, update the task manifest to reference the versioned folder (e.g. clients/log-writer_v1.0.0).');
    process.exit(1);
  }

  const productionRoot = path.join(AUTOMATIONS_LIBRARY_PATH, PRODUCTION_DIR);
  if (!fs.existsSync(productionRoot)) {
    fs.mkdirSync(productionRoot, { recursive: true });
  }

  console.log('Deploying', taskId, 'from Test to Production...');
  copyRecursive(srcDir, destDir);

  const taskDefPath = path.join(destDir, 'task-definition.md');
  if (fs.existsSync(taskDefPath)) {
    setTaskDefinitionStatus(taskDefPath, 'ACTIVE');
    console.log('Updated task-definition.md STATUS to ACTIVE');
  } else {
    console.warn('No task-definition.md found in destination; remember to set STATUS to ACTIVE.');
  }

  const version = readTaskDefinitionVersion(taskDefPath) || entry.version;
  const location = PRODUCTION_DIR + '/' + taskId;
  registerOrUpdateTask(
    { task_id: taskId, status: 'ACTIVE', environment: 'production', version, location },
    {
      addIfNew: false,
      production: { status: 'ACTIVE', version, location, deployed_at: new Date().toISOString() },
    }
  );
  console.log('Updated task registry: status ACTIVE, environment production, version ' + version);
}

main();
