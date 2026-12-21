/**
 * Configuration for core-knowledge scripts.
 * Paths are resolved from this file's location so scripts work regardless of cwd.
 */

const path = require('path');
const fs = require('fs');

/** Root of the core-knowledge repository (parent of scripts/) — resolved by traversal, no folder name */
const CORE_KNOWLEDGE_ROOT = path.resolve(__dirname, '..');

/** Path to the task catalog YAML (task-registry) */
const TASK_CATALOG_PATH = path.join(CORE_KNOWLEDGE_ROOT, 'task-registry', 'task-catalog.yaml');

const STORAGE_REGISTRY_DIR = path.join(CORE_KNOWLEDGE_ROOT, 'storage-registry');
const SCHEMAS_DIR = path.join(CORE_KNOWLEDGE_ROOT, 'schemas');

/** Governed operational registry paths (see docs/brain-write-policy.md) */
const STORAGE_MAP_PATH = path.join(STORAGE_REGISTRY_DIR, 'storage-map.yaml');
const DATA_DICTIONARY_YAML_PATH = path.join(STORAGE_REGISTRY_DIR, 'data-dictionary.yaml');
const DATA_DICTIONARY_MD_PATH = path.join(STORAGE_REGISTRY_DIR, 'data-dictionary.md');
const PROJECT_CONFIG_PATH = path.join(CORE_KNOWLEDGE_ROOT, 'project-config.yaml');
const ALLOWED_VALUES_PATH = path.join(SCHEMAS_DIR, 'allowed-values.md');
const DB_TABLES_SQL_PATH = path.join(SCHEMAS_DIR, 'db-tables.sql');

/** Folder names inside the automations library root (as used in docs and scripts) */
const AUTOMATIONS_LIBRARY = {
  TEST_DIR: 'Test',
  PRODUCTION_DIR: 'Production',
  SHARED_DIR: 'shared',
};

/** Key in project-config.yaml that names the automations library folder */
const LIBRARY_DIR_KEY = 'automations_library_dir';

/** Read automations_library_dir from project-config.yaml; returns undefined if absent. */
function readLibraryDirFromProjectConfig() {
  if (!fs.existsSync(PROJECT_CONFIG_PATH)) return undefined;
  const YAML = require('yaml');
  let config;
  try {
    config = YAML.parse(fs.readFileSync(PROJECT_CONFIG_PATH, 'utf8')) || {};
  } catch (e) {
    throw new Error('Could not parse ' + PROJECT_CONFIG_PATH + ': ' + e.message);
  }
  const value = config[LIBRARY_DIR_KEY];
  if (value === undefined || value === null || String(value).trim() === '') return undefined;
  if (typeof value !== 'string') {
    throw new Error(LIBRARY_DIR_KEY + ' in ' + PROJECT_CONFIG_PATH + ' must be a string (folder name).');
  }
  return value.trim();
}

/**
 * Absolute path to the automations library (folder containing Production/, Test/, shared/, logs/).
 * Resolution order:
 *   1. env AUTOMATIONS_LIBRARY_PATH   — absolute path
 *   2. env AUTOMATIONS_LIBRARY_DIRNAME — folder name, sibling of core-knowledge
 *   3. automations_library_dir in project-config.yaml — folder name, sibling of core-knowledge
 *   4. otherwise: error (no guessed default)
 * The resolved folder must exist and contain Test/ and Production/.
 */
function resolveAutomationsLibraryPath() {
  let resolved;
  let source;
  if (process.env.AUTOMATIONS_LIBRARY_PATH) {
    resolved = path.resolve(process.env.AUTOMATIONS_LIBRARY_PATH);
    source = 'env AUTOMATIONS_LIBRARY_PATH';
  } else if (process.env.AUTOMATIONS_LIBRARY_DIRNAME) {
    resolved = path.resolve(CORE_KNOWLEDGE_ROOT, '..', process.env.AUTOMATIONS_LIBRARY_DIRNAME);
    source = 'env AUTOMATIONS_LIBRARY_DIRNAME';
  } else {
    const dirName = readLibraryDirFromProjectConfig();
    if (!dirName) {
      throw new Error(
        'Automations library folder is not configured. Set "' + LIBRARY_DIR_KEY + '" in ' + PROJECT_CONFIG_PATH +
        ' to the name of the sibling folder that holds Test/, Production/, shared/ and logs/' +
        ' (or set env AUTOMATIONS_LIBRARY_PATH / AUTOMATIONS_LIBRARY_DIRNAME).'
      );
    }
    resolved = path.resolve(CORE_KNOWLEDGE_ROOT, '..', dirName);
    source = LIBRARY_DIR_KEY + ' in project-config.yaml';
  }

  const missing = [AUTOMATIONS_LIBRARY.TEST_DIR, AUTOMATIONS_LIBRARY.PRODUCTION_DIR].filter(
    (d) => !fs.existsSync(path.join(resolved, d))
  );
  if (!fs.existsSync(resolved) || missing.length) {
    throw new Error(
      'Automations library not found at ' + resolved + ' (from ' + source + '): ' +
      (fs.existsSync(resolved) ? 'missing ' + missing.join('/ and ') + '/.' : 'folder does not exist.') +
      ' Expected a folder containing Test/ and Production/.'
    );
  }
  return resolved;
}

let cachedLibraryPath;

module.exports = {
  CORE_KNOWLEDGE_ROOT,
  TASK_CATALOG_PATH,
  STORAGE_MAP_PATH,
  DATA_DICTIONARY_YAML_PATH,
  DATA_DICTIONARY_MD_PATH,
  PROJECT_CONFIG_PATH,
  ALLOWED_VALUES_PATH,
  DB_TABLES_SQL_PATH,
  AUTOMATIONS_LIBRARY,
};

/*
 * Resolved lazily on first access, so scripts that never use the library
 * (register-entity, update-project-config, ...) still load when it is not configured.
 */
Object.defineProperty(module.exports, 'AUTOMATIONS_LIBRARY_PATH', {
  enumerable: true,
  get() {
    if (cachedLibraryPath === undefined) cachedLibraryPath = resolveAutomationsLibraryPath();
    return cachedLibraryPath;
  },
});
