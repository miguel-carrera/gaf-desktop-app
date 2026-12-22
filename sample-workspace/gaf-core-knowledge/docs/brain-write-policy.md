# Brain write policy (operational registry)

Agents and operators must **not** edit governed Brain files directly. Use the scripts in `scripts/` with a JSON payload (or run a render script after YAML changes).

**Out of scope (human or normal PR edits):** `README.md`, `docs/`, `prompts/`, `templates/`, `storage-registry/env-reference-*.md`.

**Enforcement (CI / pre-commit):** planned later; until then, follow this policy and Cursor rules.

---

## Governed files

| File | Canonical source | Script |
|------|------------------|--------|
| `task-registry/task-catalog.yaml` | YAML | `register-task.js` (also used by `deploy-task.js` and `cancel-update.js`); only `deploy-task.js` adds a `production` record; a status change also updates `STATUS` in the task's `task-definition.md` |
| `storage-registry/storage-map.yaml` | YAML | `register-storage-node.js` |
| `storage-registry/data-dictionary.yaml` | YAML | `register-entity.js` |
| `storage-registry/data-dictionary.md` | **Generated** | `render-data-dictionary.js` (also run by `register-entity.js`) |
| `project-config.yaml` | YAML | `update-project-config.js` |
| `schemas/allowed-values.md` | Markdown (script-written) | `update-allowed-values.js` |
| `schemas/db-tables.sql` | SQL (script-written) | `update-db-schema.js` |

**Read rule:** At build time, prefer `data-dictionary.yaml` for machine use; `data-dictionary.md` is for human-readable view (do not edit by hand).

**No comments in governed YAML:** the scripts rewrite the whole file, which removes `#` comments. Put explanations in `docs/` or in a YAML value such as `description` or `purpose`. Files in `templates/` are not governed and may keep comments.

**Storage map:** the nodes in a new project's `storage-map.yaml` are placeholders (`PrimarySQL`, `MediaVault`, etc.). Add your own nodes, or update the existing ones, with `register-storage-node.js`; it cannot remove or rename a node. Set `"bump_version": true` when you add a node or change its tables, and update `data-dictionary.yaml` and `schemas/` through their scripts.

---

## Data dictionary YAML shape

Top-level:

```yaml
version: "1.0"
description: "Semantic definitions for storage entities."
last_updated: "2026-06-01T12:00:00.000Z"
entities: []
```

Each item in `entities`:

| Field | Required | Notes |
|-------|----------|--------|
| `entity_id` | yes | Unique id (e.g. `inventory`, `automation_logs`) |
| `kind` | yes | `relational_table` \| `file_log` \| `object_prefix` \| `vector_namespace` \| `cache_patterns` |
| `storage_id` | usually | Key under `storage-map.yaml` → `storage_nodes` (omit for `file_log` if not tied to a node) |
| `title` | no | Section heading in generated Markdown |
| `description` | no | Free text |
| `fields` | for table/log | `{ name, type, description }[]` |
| `path_pattern` | object_prefix | e.g. `products/{category}/{sku}/` |
| `notes` | no | String bullets (object/vector) |
| `namespace` | vector_namespace | Namespace name |
| `vector_config` | vector_namespace | Object (model, required_metadata_fields, document_types) |
| `patterns` | cache_patterns | `{ key_pattern, ttl, purpose }[]` |
| `path_format` | file_log | Where/how logs are stored |

Use `node scripts/register-entity.js scripts/entity-payload.example.json` for examples.

---

## Script index

Run from **core-knowledge root** unless noted.

```bash
node scripts/register-task.js <task-payload.json>
node scripts/deploy-task.js <task_id>
node scripts/publish-library.js <category> <library_name> [major|minor|patch]
node scripts/register-storage-node.js <storage-node-payload.json>
node scripts/register-entity.js <entity-payload.json>
node scripts/render-data-dictionary.js
node scripts/update-project-config.js <project-config-payload.json>
node scripts/update-allowed-values.js <allowed-values-payload.json>
node scripts/update-db-schema.js <db-schema-payload.json>
```

See `scripts/README.md` for details.
