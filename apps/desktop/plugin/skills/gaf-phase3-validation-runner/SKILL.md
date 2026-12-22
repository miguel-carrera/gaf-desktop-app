---
name: gaf-phase3-validation-runner
description: >
  Runs GAF Phase 3 validation for a task: artifact consistency, storage registry
  compliance, schema compliance, security (no hardcoded secrets), scope (declared
  entities only), success path, failure path, status transitions, and logging
  coverage. Produces pass/fail evidence for each checklist item. Use when
  implementation is complete and the task needs final validation before deployment.
---

# GAF Phase 3 Validation Runner

## Role

Execute the mandatory validation checklist and produce clear, evidence-backed
pass/fail results for every item. A PASS is only valid when all blocking items
are satisfied. This checklist must be completed and signed off before the task's
status is set to `VALIDATED`, which `deploy-task.js` requires.

---

## Required Inputs

- `task_id` and environment (`Test`)
- All task artifacts: `task-definition.md`, `manifest.yaml`, `automation-doc.md`, runtime code
- Core-knowledge references:
  - `storage-registry/storage-map.yaml`
  - `storage-registry/data-dictionary.yaml`
  - `schemas/db-tables.sql`
  - `schemas/allowed-values.md`
  - `task-registry/task-catalog.yaml`

---

## Validation Checklist

Work through each item in order. Record evidence for every item — do not leave any blank.

---

### 1. Artifact Consistency

Run `gaf-manifest-doc-consistency-auditor` checks (or inline the checks):

- [ ] `task_id`, `name`, `owner`, `version` are identical across `task-definition.md`, `manifest.yaml`, `automation-doc.md`, and `task-catalog.yaml`, in each file that has the field.
- [ ] `status` is identical in `task-definition.md` and `task-catalog.yaml` (the other files don't have it).
- [ ] `storage_dependencies` in `manifest.yaml` match all storage access in runtime code — no undeclared access, no declared-but-unused entries (warnings only).
- [ ] `shared_dependencies` reference published versioned folders (`_v<n.n.n>`).
- [ ] No cross-file contradictions in failure protocol.
- [ ] `parameters` in `manifest.yaml` lists every command-line option that the code reads, and nothing else. `required`, `options`, and `format` match what the code accepts.

**Evidence:** List each file checked and whether fields aligned.

---

### 2. Storage Registry Compliance

- [ ] Every `storage_id` in `manifest.yaml` exists as a key in `storage-registry/storage-map.yaml`.
- [ ] Every entity in `storage_dependencies[].entities[]` exists in `storage-registry/data-dictionary.yaml`.
- [ ] All storage connections in runtime code use environment variables, or a git-ignored config file for local runs — no hardcoded connection strings, hosts, or ports.
- [ ] `access_method` for each storage node matches the access method used in code (from `storage-map.yaml`).

**Evidence:** List each storage_id and entity checked, and result (found / not found).

---

### 3. Schema Compliance

- [ ] Every write to a `relational_db` table is validated against `schemas/db-tables.sql` — all columns exist, types are compatible, NOT NULL columns are always populated.
- [ ] Every status value written to storage appears in `schemas/allowed-values.md`.
- [ ] Object store writes match the `path_pattern` in `data-dictionary.yaml`.
- [ ] Vector store writes include all `required_metadata_fields` from `data-dictionary.yaml`.
- [ ] Log writes include all required fields: `agent_id`, `task_name`, `task_id`, `status`, `created_at`.

**Evidence:** For each write path, state which schema/entity was checked and the result.

---

### 4. Security Check — No Hardcoded Secrets

Search all runtime files for:
- API keys, tokens, passwords, connection strings
- Hardcoded IP addresses or hostnames for external services
- Base64-encoded credentials

Patterns to search: `password`, `secret`, `api_key`, `apikey`, `token`, `auth`, `bearer`, `private_key`, `DATABASE_URL` (as a value, not a reference to `process.env.DATABASE_URL`)

- [ ] No hardcoded secrets found in any runtime file.
- [ ] All credentials come from `process.env.*` (variables listed in `env-reference-test.md`), or from a config file when the task runs locally.
- [ ] A task that runs anywhere else (server, CI, cloud job) can get every credential from `process.env.*`.
- [ ] Every config file that holds a secret is ignored by git (`git check-ignore <file>`).

**Evidence:** List files searched and result (clean / issue found at line X).

---

### 5. Scope — Declared Entities Only (No Ghost Data)

- [ ] Every data source read or written in runtime code is declared in `manifest.yaml` → `storage_dependencies`.
- [ ] No access to storage nodes or entities outside the manifest.
- [ ] No reads from `gaf-core-knowledge` at runtime (boundary check).
- [ ] Local input and output files use the folders from `project-config.yaml` → `local_filesystem` (by default `work/{Test|Production}/{input|output}/{TaskFolder}/`), for the environment that the task runs in. None are in the task folder. Another folder is only fine if the task definition says why.

**Evidence:** List each storage access in code and confirm its manifest declaration.

---

### 6. Success Path Verification

Run or trace the success path end-to-end:

- [ ] Task can be triggered correctly (EVENT / SCHEDULE / MANUAL per task-definition).
- [ ] If the task has `parameters`: it works with them passed as `--name value`, and without the optional ones.
- [ ] All env vars from `env-reference-test.md` are available in the test environment (or their values are in the local config file).
- [ ] Data fetched from declared storage nodes.
- [ ] All transformations produce the expected output format (per task-definition `OUTPUT_SPECIFICATION`).
- [ ] Output written to correct `DESTINATION_STORAGE_ID` and `DESTINATION_ENTITY`.
- [ ] Log entry written with `status: success` on completion.
- [ ] Success metric from task-definition `SUCCESS_METRIC` is achievable and testable.

**Evidence:** Describe the test run or trace, including actual output vs. expected.

---

### 7. Failure Path Verification

Test or trace the failure path:

- [ ] Missing or invalid required parameter → task fails before any work starts, with `status: failed` and a meaningful `error_message`.
- [ ] Missing required env var or config value → task fails fast with `status: failed` log entry and meaningful `error_message`.
- [ ] Stale or invalid data (fails `DATA_INTEGRITY_CHECK`) → task follows failure protocol from `automation-doc.md` and `manifest.yaml`.
- [ ] Storage write failure → exception is caught, `status: failed` is written, resources are released (no connection leaks).
- [ ] Failure protocol documented in `automation-doc.md` matches what the code actually does.

**Evidence:** Describe each failure scenario tested and the observed behavior.

---

### 8. Status Transition Verification

- [ ] `running` is written before any business logic executes.
- [ ] `success` is written only after all logic completes without error.
- [ ] `failed` is written in the catch/finally block on any unhandled error.
- [ ] No path through the code exits without writing a final status.
- [ ] Status values are only from `allowed-values.md`: `{running, success, failed}`.

**Evidence:** Trace all execution paths and confirm status writes at each exit point.

---

### 9. Logging Coverage

- [ ] Structured JSON log at task start.
- [ ] Structured JSON log at major checkpoints (fetch, transform, write).
- [ ] Structured JSON log at task completion (success or failure).
- [ ] All log entries include `task_id` and `created_at` at minimum.
- [ ] Log written to path/format defined by `file_log` entity in `data-dictionary.yaml`.

**Evidence:** List the log events emitted and confirm they match the data-dictionary format.

---

### 10. Performance Benchmarks

- [ ] Execution time measured and within acceptable limits (per task-definition or SLA, if specified).
- [ ] Resource usage (memory, DB connections) observed and not excessive.

**Evidence:** Measured values or "no SLA specified in task-definition — benchmark noted for monitoring."

---

## Output

Use `templates/validation-checklist-template.md` to record formal sign-off. Return:

```
## Phase 3 Validation: {task_id}

### Validation Result: PASS | FAIL

### Blocking Issues (if FAIL)
- [{checklist item}] {description of failure}
  Required fix: {exact action}

### Evidence by Checklist Item

1. Artifact Consistency: {PASS|FAIL} — {brief evidence}
2. Storage Registry Compliance: {PASS|FAIL} — {brief evidence}
3. Schema Compliance: {PASS|FAIL} — {brief evidence}
4. Security: {PASS|FAIL} — {brief evidence}
5. Scope: {PASS|FAIL} — {brief evidence}
6. Success Path: {PASS|FAIL} — {brief evidence}
7. Failure Path: {PASS|FAIL} — {brief evidence}
8. Status Transitions: {PASS|FAIL} — {brief evidence}
9. Logging Coverage: {PASS|FAIL} — {brief evidence}
10. Performance: {PASS|FAIL|N/A} — {brief evidence}

### Recommended Next Step
{Fix list with specific items | Set status to VALIDATED, then proceed to gaf-predeploy-readiness-advisor}
```

After a PASS **and** the user's explicit sign-off, the status is set from the core-knowledge root.
The script updates `task-catalog.yaml` and `task-definition.md`:

```bash
# task-validated.json: { "task_id": "{task_id}", "status": "VALIDATED" }
node scripts/register-task.js task-validated.json
```

---

## Guardrails

- Do not mark PASS when any blocking issue exists.
- Never set `VALIDATED` on a FAIL, or without the user's sign-off.
- A PASS covers only the files that were checked. If any task file changes afterwards (other than `STATUS`), the task must be validated again. Set it back to `IN_DEVELOPMENT` before the change (see `gaf-workflow-orchestrator`, Step 2b).
- Do not skip checklist items — if an item cannot be verified, explain why and flag as a blocker.
- Separate hard blockers (will cause runtime failure or governance violation) from informational gaps (nice to have).
- Do not run Phase 3 on Production artifacts — this checklist is for the Test environment before promotion.
