#!/usr/bin/env node
/**
 * Add or update an entity in storage-registry/data-dictionary.yaml and regenerate data-dictionary.md.
 * Pass entity data as JSON. New entity: entity_id + kind + required fields for kind.
 * Update: entity_id plus fields to change.
 */

const fs = require('fs');
const YAML = require('yaml');
const { loadJsonPayload } = require('./lib/load-payload.js');
const { ENTITY_KINDS, renderDataDictionary } = require('./lib/render-data-dictionary.js');
const { DATA_DICTIONARY_YAML_PATH } = require('./config.js');

function loadDictionary() {
  if (!fs.existsSync(DATA_DICTIONARY_YAML_PATH)) {
    return { version: '1.0', description: '', last_updated: null, entities: [] };
  }
  const dict = YAML.parse(fs.readFileSync(DATA_DICTIONARY_YAML_PATH, 'utf8'));
  if (!Array.isArray(dict.entities)) dict.entities = [];
  return dict;
}

function validateEntity(payload, isNew) {
  if (!payload.entity_id || typeof payload.entity_id !== 'string') {
    throw new Error('entity_id (string) is required.');
  }
  if (isNew && !payload.kind) {
    throw new Error('kind is required for a new entity.');
  }
  if (payload.kind !== undefined && !ENTITY_KINDS.includes(payload.kind)) {
    throw new Error('kind must be one of: ' + ENTITY_KINDS.join(', '));
  }
  const kind = payload.kind;
  if (isNew && (kind === 'relational_table' || kind === 'file_log') && !Array.isArray(payload.fields)) {
    throw new Error('fields array is required for relational_table and file_log.');
  }
  if (isNew && kind === 'object_prefix' && !payload.path_pattern) {
    throw new Error('path_pattern is required for object_prefix.');
  }
  if (isNew && kind === 'vector_namespace' && !payload.namespace) {
    throw new Error('namespace is required for vector_namespace.');
  }
  if (isNew && kind === 'cache_patterns' && !Array.isArray(payload.patterns)) {
    throw new Error('patterns array is required for cache_patterns.');
  }
}

function mergeEntity(existing, payload) {
  const merged = { ...existing };
  for (const key of Object.keys(payload)) {
    if (payload[key] !== undefined) merged[key] = payload[key];
  }
  merged.entity_id = existing.entity_id;
  return merged;
}

function registerOrUpdateEntity(payload) {
  const entityId = payload.entity_id.trim();
  const dict = loadDictionary();
  const idx = dict.entities.findIndex((e) => e.entity_id === entityId);
  const isNew = idx < 0;

  validateEntity(payload, isNew);

  if (isNew) {
    dict.entities.push({ ...payload, entity_id: entityId });
  } else {
    dict.entities[idx] = mergeEntity(dict.entities[idx], payload);
  }

  dict.last_updated = new Date().toISOString();
  fs.writeFileSync(DATA_DICTIONARY_YAML_PATH, YAML.stringify(dict, { lineWidth: 0 }), 'utf8');
  const renderResult = renderDataDictionary();
  return { entityId, isNew, ...renderResult };
}

function main() {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: node register-entity.js <entity-payload.json>');
    console.error('Kinds:', ENTITY_KINDS.join(', '));
    console.error('See scripts/entity-payload.example.json and docs/brain-write-policy.md');
    process.exit(1);
  }

  try {
    const payload = loadJsonPayload(inputPath);
    const result = registerOrUpdateEntity(payload);
    console.log(result.isNew ? 'Registered entity:' : 'Updated entity:', result.entityId);
    console.log('YAML:', result.yamlPath);
    console.log('MD:  ', result.mdPath);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { registerOrUpdateEntity };
