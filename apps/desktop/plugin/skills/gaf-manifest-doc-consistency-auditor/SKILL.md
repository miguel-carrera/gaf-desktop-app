---
name: gaf-manifest-doc-consistency-auditor
description: >
  Audits cross-file consistency across a GAF task's artifacts: task-definition.md,
  manifest.yaml, automation-doc.md, runtime code, and task-catalog.yaml. Detects
  mismatches in identifiers, storage dependencies, shared dependencies, and failure
  protocols before they cause runtime failures. Use before Phase 2 coding, during
  review, and before Phase 3 validation.
---

# GAF Manifest and Doc Consistency Auditor

## Role

Detect drift across all Phase 1 artifacts before it causes runtime failures or
validation blockers. Every finding must include the affected file, the exact
mismatch, and a concrete fix instruction.

---

## Required Inputs

- `task_id` — used to locate the task folder
- Environment — `Test` or `Production`
- Automations library root path (if not already known)

---

## Files to Read

Read all of the following before running any checks:

```
[automations-library-root]/
  {env}/{task_id}/task-definition.md
  {env}/{task_id}/manifest.yaml
  {env}/{task_id}/automation-doc.md
  {env}/{task_id}/run.js  (and scripts/ files if present)
  {env}/{task_id}/package.json  (if present)

[core-knowledge-root]/
  task-registry/task-catalog.yaml
  storage-registry/storage-map.yaml
  storage-registry/data-dictionary.yaml
```

If any file is missing, report it as a **Critical** finding before running further checks.

---

## Check 1 — Identifier Alignment

Verify these fields are identical across all artifacts that declare them:

| Field | task-definition.md | manifest.yaml | automation-doc.md | task-catalog.yaml |
|---|---|---|---|---|
| `task_id` | section 1 METADATA (implied by filename/folder) | `task_id:` | `APPLICATION_ID:` | `task_id:` |
| `name` | (folder name = task_id) | `name:` | — | `name:` |
| `owner` | `OWNER:` | — | `RESPONSIBLE:` | `owner:` |
| `status` | `STATUS:` | — | — | `status:` |
| `version` | `VERSION:` | `version:` | `VERSION:` | `version:` |
| `complexity_tier` | `COMPLEXITY_TIER:` | — | — | `complexity_tier:` |

Flag any mismatch as **Critical**.

Older `automation-doc.md` files can still have a `STATUS:` line. It is no longer used: don't compare it, and report it as **Info** (remove the line).

---

## Check 2 — Storage Dependencies

For each `storage_dependencies` entry in `manifest.yaml`:

1. **storage-map.yaml** — confirm the `storage_id` exists as a key under `storage_nodes`.
2. **data-dictionary.yaml** — confirm each entity in `entities[]` exists.
3. **task-definition.md** — confirm `DATA_INTEGRATION.STORAGE_ID` and `ENTITY` match manifest entries.
4. **Runtime code** — scan `run.js` and all files under `scripts/` for storage access patterns:
   - Connection strings, client instantiation, table/entity names
   - Any storage node or entity referenced in code must appear in manifest `storage_dependencies`
   - Any storage node or entity in the manifest but absent from code is a **Warning** (declared but unused)

Flag undeclared storage access (code uses storage not in manifest) as **Critical**.

---

## Check 3 — Shared Dependencies

For each entry in `manifest.yaml` `shared_dependencies`:

1. Confirm the `folder` path uses a published versioned name: `{lib-name}_v{n.n.n}`.
   - Development folder references (no `_v`) are a **Critical** blocker for deployment.
2. Confirm the referenced path exists in the automations library's `shared/` directory.
3. Confirm any `require()` or `import` in runtime code that references `shared/` matches the exact folder name declared in the manifest.

---

## Check 4 — Failure Protocol

1. `manifest.yaml` → `failure_protocol` fields (`on_data_missing`, `on_system_failure`)
2. `automation-doc.md` → `FAILSAFE & ERROR HANDLING` section
3. `task-definition.md` → any failure/error handling notes

These must not contradict each other. Missing failure protocol in automation-doc when manifest has one → **Warning**.

---

## Check 4b — Parameters

Compare `manifest.yaml` → `parameters` with the command-line options that `run.js` and `scripts/` read (`process.argv`, `parseArgs`):

1. An option that the code reads but the manifest doesn't list → **Critical**: GAF Console can't ask for it.
2. A parameter in the manifest that the code doesn't read → **Critical**: the user's value would be ignored.
3. `required`, `options`, and `format` must match what the code accepts → **Critical** if not.
4. An optional parameter without `help` that says what happens when it is empty → **Warning**.
5. A secret or the environment as a parameter → **Critical**.

No `parameters` and no options in the code is a pass.

---

## Check 4c — Local Files

Only if the task reads or writes files on the computer. For input and output separately, the folders are defined by `local_files` in `manifest.yaml`, or else by `local_filesystem` in core-knowledge's `project-config.yaml`. Fill in `{env}`, `{task_id}`, and `{task_folder}` (PascalCase of `task_id`); any other placeholder, such as `{client_id}`, is a value of the run.

1. The code or a document uses the task folder for data, or data files are in it → **Critical**. Test data for automated tests is fine.
2. The code uses a folder that neither file defines, or another one than they define → **Critical**. Fix the definition or the code, whichever is wrong.
3. The definition has `{env}`, but the code always uses the folder of one environment → **Critical**: production would read or write Test files, or the other way round.
4. The definition has no `{env}` → **Warning**, unless the task definition says why both environments share the folder.
5. `none`, but the code reads or writes local files → **Critical**. Temporary files and caches that the task can create again are fine.
6. The documents name different folders than the definition → **Critical**.

---

## Check 5 — Runtime Boundary

Scan all files in `{env}/{task_id}/` (including `scripts/`):

- Search for any `require`, `import`, `fs.readFile`, `path.join`, or similar that references `gaf-core-knowledge`, `core-knowledge`, `task-catalog`, `storage-map`, `data-dictionary`, or `templates`.
- Any runtime read of core-knowledge files → **Critical** (boundary violation).

---

## Check 6 — Task Catalog Alignment

Read `task-registry/task-catalog.yaml`:

- Confirm `task_id` entry exists.
- Confirm `storage_dependencies` in catalog summarizes what is in `manifest.yaml`.
- When auditing the folder in the entry's `location`: confirm `environment` matches it (`test` or `production`), and `status` matches `STATUS` in its `task-definition.md`.
- When auditing `Production/` while an update is in progress (`location` is in `Test/`): compare with the `production` record instead. `production.status` and `production.version` must match `STATUS` and `VERSION` in `Production/{task_id}/task-definition.md`. The other catalog fields are about the update, so don't compare them.
- A task folder in `Production/` without a `production` record → **Warning**. The next `register-task.js` update adds it.

Missing catalog entry → **Warning** if in Test, **Critical** if in Production.

---

## Reporting Format

Group findings by severity:

```
## Consistency Audit: {task_id}

### Critical — must fix before validation or deployment
- [{file}] {mismatch description}
  Fix: {exact action, e.g. "Change manifest.yaml storage_id from 'db' to 'relational_db' to match storage-map.yaml key"}

### Warning — should fix for maintainability/governance
- [{file}] {issue description}
  Fix: {exact action}

### Info — optional cleanup
- [{file}] {note}

### Summary
Blockers: {n Critical findings}
Warnings: {n Warning findings}
Recommended next step: {fix blockers → re-run audit | proceed to Phase 2 | proceed to Phase 3}
```

If zero Critical findings: state explicitly "No critical findings — artifacts are consistent."

---

## Guardrails

- Do not silently rewrite files to fix mismatches. Report findings and recommended fixes; let the user apply them (or explicitly ask for permission to apply a specific fix).
- Do not mark the audit as passed if any Critical finding exists.
- Do not audit Production artifacts unless Phase 3 validation has been completed.
