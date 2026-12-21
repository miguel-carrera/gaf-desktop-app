#!/usr/bin/env node
/**
 * Add or update a storage node in storage-registry/storage-map.yaml.
 * New node: storage_id + node object. Update: storage_id + partial node fields.
 */

const fs = require('fs');
const YAML = require('yaml');
const { loadJsonPayload } = require('./lib/load-payload.js');
const { STORAGE_MAP_PATH } = require('./config.js');

function loadStorageMap() {
  if (!fs.existsSync(STORAGE_MAP_PATH)) {
    throw new Error('Storage map not found: ' + STORAGE_MAP_PATH);
  }
  return YAML.parse(fs.readFileSync(STORAGE_MAP_PATH, 'utf8'));
}

function registerOrUpdateStorageNode(payload) {
  const storageId = payload.storage_id && typeof payload.storage_id === 'string' ? payload.storage_id.trim() : null;
  if (!storageId) {
    throw new Error('storage_id (string) is required.');
  }

  const map = loadStorageMap();
  if (!map.storage_nodes || typeof map.storage_nodes !== 'object') {
    map.storage_nodes = {};
  }

  const isNew = map.storage_nodes[storageId] === undefined;
  const nodePayload = payload.node;

  if (isNew) {
    if (!nodePayload || typeof nodePayload !== 'object') {
      throw new Error('node object is required when adding a new storage_id.');
    }
    map.storage_nodes[storageId] = nodePayload;
  } else {
    if (!nodePayload || typeof nodePayload !== 'object') {
      throw new Error('node object with fields to merge is required for update.');
    }
    map.storage_nodes[storageId] = { ...map.storage_nodes[storageId], ...nodePayload };
  }

  if (payload.bump_version) {
    const parts = String(map.version || '1.0').split('.').map((n) => parseInt(n, 10) || 0);
    parts[parts.length - 1] = (parts[parts.length - 1] || 0) + 1;
    map.version = parts.join('.');
  }

  const newYaml = YAML.stringify(map, { lineWidth: 0 });
  fs.writeFileSync(STORAGE_MAP_PATH, newYaml, 'utf8');
  return { storageId, isNew, path: STORAGE_MAP_PATH };
}

function main() {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: node register-storage-node.js <storage-node-payload.json>');
    console.error('Example new: { "storage_id": "relational_db", "bump_version": true, "node": { ... } }');
    console.error('Example update: { "storage_id": "relational_db", "node": { "tables": ["a","b"] } }');
    process.exit(1);
  }

  try {
    const payload = loadJsonPayload(inputPath);
    const result = registerOrUpdateStorageNode(payload);
    console.log(result.isNew ? 'Registered storage node:' : 'Updated storage node:', result.storageId);
    console.log('Map:', result.path);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { registerOrUpdateStorageNode };
