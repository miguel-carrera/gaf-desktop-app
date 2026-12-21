#!/usr/bin/env node
/**
 * Rewrite schemas/db-tables.sql from JSON payload.
 * Payload: { "header": "optional comment block", "statements": ["CREATE TABLE ...", ...] }
 * Or: { "sql": "full file contents without auto-header" }
 */

const fs = require('fs');
const { loadJsonPayload } = require('./lib/load-payload.js');
const { DB_TABLES_SQL_PATH } = require('./config.js');

const DEFAULT_HEADER = `-- DDL for relational tables (governed file).
-- Do not edit by hand. Update via node scripts/update-db-schema.js <payload.json>
-- Keep in sync with storage-registry/data-dictionary.yaml (relational_table entities).
`;

function buildSql(payload) {
  if (payload.sql && typeof payload.sql === 'string') {
    return payload.sql.trim() + '\n';
  }

  const header = payload.header !== undefined ? payload.header : DEFAULT_HEADER;
  const statements = payload.statements || [];
  const parts = [header.trim(), ''];
  for (const stmt of statements) {
    const s = String(stmt).trim();
    if (s) parts.push(s.endsWith(';') ? s : s + ';', '');
  }
  return parts.join('\n');
}

function updateDbSchema(payload) {
  if (!payload.sql && (!payload.statements || !Array.isArray(payload.statements))) {
    throw new Error('Payload must include sql (string) or statements (array).');
  }

  const sql = buildSql(payload);
  fs.writeFileSync(DB_TABLES_SQL_PATH, sql, 'utf8');
  return { path: DB_TABLES_SQL_PATH };
}

function main() {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: node update-db-schema.js <db-schema-payload.json>');
    console.error('Example: { "statements": [] }  — empty schema');
    process.exit(1);
  }

  try {
    const payload = loadJsonPayload(inputPath);
    const result = updateDbSchema(payload);
    console.log('Wrote db-tables.sql');
    console.log('Path:', result.path);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { updateDbSchema };
