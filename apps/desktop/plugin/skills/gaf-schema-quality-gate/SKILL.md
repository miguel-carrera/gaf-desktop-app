---
name: gaf-schema-quality-gate
description: >
  Enforces GAF schema and allowed-value gates before data writes. Maps every
  write operation and payload field to db-tables.sql, allowed-values.md, and
  data-dictionary.yaml. Validates status transitions against allowed values.
  Confirms manifest declares all referenced storage and entities. Use during
  Phase 2 implementation when adding write paths, or before Phase 3 validation.
---

# GAF Schema Quality Gate

## Role

Prevent invalid writes and illegal status values by running a full schema and
data-dictionary gate on every write operation in the task's runtime code.
Outputs a Pass or Fail with a blocking issue list and concrete remediations.

---

## Required References

Read all of the following before running gates:

```
[core-knowledge-root]/
  schemas/db-tables.sql
  schemas/allowed-values.md
  storage-registry/data-dictionary.yaml       ← canonical; generated .md is human view
  storage-registry/storage-map.yaml

[automations-library-root]/
  {env}/{task_id}/manifest.yaml
  {env}/{task_id}/run.js
  {env}/{task_id}/scripts/*.js (all runtime files)
```

---

## Step 1 — Identify All Write Operations

Scan `run.js` and all files under `scripts/` for every write operation:

- SQL: `INSERT`, `UPDATE`, `UPSERT`, `DELETE`
- Object store: file writes, `putObject`, `upload`
- Vector store: `upsert`, `index`
- Cache: `set`, `setex`
- Log file: structured JSON log writes

For each write, record:
- File and line number
- Storage type and target (table name, bucket/prefix, namespace, log path)
- Full payload shape (all fields being written)

---

## Step 2 — Map Each Field to Schema / Dictionary

For each write operation identified in Step 1:

**Relational DB writes:**
1. Find the table in `schemas/db-tables.sql` — confirm the `CREATE TABLE` statement exists.
2. For each field in the payload:
   - Confirm the column name exists in the DDL.
   - Confirm the data type is compatible (e.g. no string into an `INTEGER` column).
   - Confirm any `NOT NULL` column is always populated.
   - Confirm any `REFERENCES` constraint is satisfied (foreign key exists).
3. Check `storage-registry/data-dictionary.yaml` for field semantics — confirm the field's meaning matches the intended use.

**Object store writes:**
1. Find the entity in `data-dictionary.yaml` (kind: `object_prefix`).
2. Confirm the path pattern matches the declared `path_pattern`.
3. Confirm required metadata fields are present.

**Vector store writes:**
1. Find the entity in `data-dictionary.yaml` (kind: `vector_namespace`).
2. Confirm the namespace matches.
3. Confirm all `required_metadata_fields` from `vector_config` are present in the payload.

**Log file writes:**
1. Find the entity in `data-dictionary.yaml` (kind: `file_log`).
2. Confirm required fields: `agent_id`, `task_name`, `task_id`, `status`, `created_at`.
3. Confirm `status` value is from allowed values (see Step 3).

---

## Step 3 — Validate Enums and Status Transitions

Read `schemas/allowed-values.md`. For every field that holds an enum:

1. Extract all values written in code for that field.
2. Confirm each value is in the allowed list.
3. For status fields specifically, confirm the transition sequence:
   - Valid: `running → success`
   - Valid: `running → failed`
   - Invalid: jumping directly to `success` or `failed` without a prior `running` write
   - Invalid: writing any value not in `{running, success, failed}`

Flag any use of an unlisted enum value as **blocking**.

---

## Step 4 — Confirm Manifest Declares All Referenced Storage

For every storage node and entity accessed in runtime code:

1. Confirm the `storage_id` appears in `manifest.yaml` → `storage_dependencies`.
2. Confirm the entity appears in that storage_id's `entities[]` list.
3. Confirm the `access` list includes the operation type (`read` for reads, `write` for writes).

Any storage access not declared in manifest → **blocking**.

---

## Step 5 — Check for Missing or Ambiguous Mappings

Flag as blocking if:
- A field is written but has no definition in `data-dictionary.yaml` or `db-tables.sql`.
- A `storage_id` in manifest does not exist in `storage-map.yaml`.
- A schema definition exists but the code payload uses a different field name (likely a rename drift).
- Required fields (from task-definition `REQUIRED_FIELDS`) are not validated before the write.

---

## Output

```
## Schema Quality Gate: {task_id}

### Result: PASS | FAIL

### Blocking Issues (must fix before proceeding)

| Write location | Invalid/missing field | Expected definition | Remediation |
|---|---|---|---|
| {file}:{line} — {table/entity} | {field}: {issue} | {schema source + field def} | {exact fix} |

### Warnings (should fix)

| Issue | Location | Recommendation |
|---|---|---|

### Confirmed Compliant Writes

| Write | Table/Entity | Status |
|---|---|---|
| {description} | {target} | ✅ All fields validated |

### Summary
Blockers: {n}
Warnings: {n}
Next step: {fix blockers and re-run gate | proceed to gaf-phase3-validation-runner}
```

---

## Guardrails

- Do not guess schema fields. If a field is not in `db-tables.sql` or `data-dictionary.yaml`, it is a blocker — not a warning.
- Do not bypass for undeclared storage access. If the manifest doesn't declare it, it is a blocker regardless of whether the code works.
- If schema definitions are missing (table not in db-tables.sql, entity not in data-dictionary.yaml), require the user to add them via Brain scripts before this gate can pass:
  ```bash
  node scripts/update-db-schema.js <db-schema-payload.json>
  node scripts/register-entity.js <entity-payload.json>
  ```
- Never mark PASS when any blocking issue exists.
