# Core-knowledge scripts

Operational scripts for the **governed Brain registry**. Agents must use these instead of editing registry files directly. See **`docs/brain-write-policy.md`**.

All paths are defined in **`config.js`** (notably `AUTOMATIONS_LIBRARY_PATH`).

**Run from the core-knowledge root** (parent of `scripts/`), or ensure you invoke the scripts so that `config.js`’s `__dirname` remains inside `scripts/`.

Install dependencies once: `cd scripts && npm install`

## Configuration

- **`config.js`** — Paths for task catalog, storage map, data dictionary (YAML + MD), project config, schemas, and automations library folders.

### Automations library location

The automations library is the sibling folder of core-knowledge that holds `Test/`, `Production/`, `shared/` and `logs/`. Its folder name is project configuration, not code: set it in **`project-config.yaml`**:

```yaml
automations_library_dir: gaf-automations-library   # resolved as ../<name> from core-knowledge
```

`config.js` resolves `AUTOMATIONS_LIBRARY_PATH` in this order:

1. env `AUTOMATIONS_LIBRARY_PATH` — absolute path to the library
2. env `AUTOMATIONS_LIBRARY_DIRNAME` — sibling folder name
3. `automations_library_dir` in `project-config.yaml` — sibling folder name
4. none set → error naming the `automations_library_dir` key (there is no built-in default)

The resolved folder must exist and contain `Test/` and `Production/`, otherwise scripts fail with the resolved path in the message. The path is resolved on first use, so scripts that don't touch the library (registry updates) still run when it isn't configured.

## Scripts

### Task lifecycle

| Script | Governed file |
|--------|----------------|
| `register-task.js <payload.json>` | `task-registry/task-catalog.yaml` |
| `deploy-task.js <task_id>` | Production copy + catalog, including `production` (uses register-task) |
| `cancel-update.js <task_id>` | Catalog: back to the live version of a task whose update is given up |
| `publish-library.js <category> <name> [bump]` | `shared/` in automations library |

**Register:** New task needs `task_id` and required fields; update passes `task_id` + partial fields. When the payload includes `status`, `STATUS` in the task's `task-definition.md` is updated too. See `task-payload.example.json`.

```bash
node scripts/register-task.js scripts/task-payload.example.json
# deploy-task.js requires status VALIDATED in the catalog
node scripts/deploy-task.js my-task
```

**Two versions of one task:** a deployed task that is being updated exists in `Test/` and in `Production/`. `status`, `version`, `environment`, and `location` are about the version that is being worked on. The `production` record is about what is live:

```yaml
my-task:
  status: DRAFT
  version: 2.0.0
  environment: test
  location: Test/my-task
  production:              # absent if the task was never deployed
    status: ACTIVE         # or DEPRECATED
    version: 1.0.0
    location: Production/my-task
    deployed_at: 2026-12-22T15:38:00.000Z
```

Only `deploy-task.js` writes it, and `DEPRECATED` retires it. An entry from before this record existed gets one from its `Production/` folder, without `deployed_at`, the next time it is updated. `register-task.js` refuses to set `ACTIVE` on a task that isn't active.

### Storage registry

| Script | Governed file |
|--------|----------------|
| `register-storage-node.js <payload.json>` | `storage-registry/storage-map.yaml` |
| `register-entity.js <payload.json>` | `storage-registry/data-dictionary.yaml` + regenerates `.md` |
| `render-data-dictionary.js` | `storage-registry/data-dictionary.md` only |

**Storage node:** See `storage-node-payload.example.json` — `{ "storage_id", "bump_version"?, "node": { ... } }`

**Entity:** See `entity-payload.example.json` and `docs/brain-write-policy.md` for `kind` values.

**Project config:** See `project-config-payload.example.json`

```bash
node scripts/register-storage-node.js ./my-node.json
node scripts/register-entity.js scripts/entity-payload.example.json
node scripts/render-data-dictionary.js
```

### Project config and schemas

| Script | Governed file |
|--------|----------------|
| `update-project-config.js <payload.json>` | `project-config.yaml` |
| `update-allowed-values.js <payload.json>` | `schemas/allowed-values.md` |
| `update-db-schema.js <payload.json>` | `schemas/db-tables.sql` |

**Local files:** `{ "local_filesystem": { "inputs_path": "...", "outputs_path": "..." } }` changes where the workspace's tasks keep files on this computer. Only the given paths change. See `docs/operational-workflows.md` §0.

**Allowed values payload:** `{ "intro": "...", "sections": [{ "title", "description?", "values": [{ "value", "meaning" }] }] }`  
Canonical copy: `allowed-values-payload.json` (used to regenerate `schemas/allowed-values.md`). `allowed-values-payload.example.json` mirrors it for documentation.

**DB schema payload:** `{ "statements": ["CREATE TABLE ..."] }` or `{ "sql": "..." }`

```bash
node scripts/update-project-config.js ./runtime.json
node scripts/update-allowed-values.js scripts/allowed-values-payload.json
node scripts/update-db-schema.js ./schema.json
```

## Not governed by scripts

`docs/`, `prompts/`, `templates/`, `README.md`, `storage-registry/env-reference-*.md` — normal PR / human edits.
