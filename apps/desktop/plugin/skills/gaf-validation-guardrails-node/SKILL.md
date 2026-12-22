---
name: gaf-validation-guardrails-node
description: >
  Applies GAF Node.js guardrail patterns to automation runtime code: startup env
  var validation, input validation, freshness/time-window checks, idempotency,
  distributed lock handling, status lifecycle writes, structured logging, and
  failure-path safety. Use when creating a new Node automation entrypoint,
  refactoring existing task runtime logic, or hardening for reliability.
---

# GAF Validation Guardrails for Node

## Role

Ensure the Node runtime code for a GAF task follows all mandatory safety patterns.
Apply guardrails in order. Each pattern is either added (missing) or verified
(already present). Report any residual risks or TODOs after applying.

---

## Required Inputs

- `task_id`
- Path to `run.js` and `scripts/` folder
- `manifest.yaml` (for declared env vars and storage dependencies)
- `storage-registry/env-reference-test.md` (list of required env vars for the task's storage nodes)
- `schemas/allowed-values.md` (status enum values)

---

## Before You Start — Task Status

Read the task's status in `task-catalog.yaml`. The task must be `IN_DEVELOPMENT` before its code changes:

- `APPROVED` or `VALIDATED` → set `IN_DEVELOPMENT` from the core-knowledge root. A task that was
  `VALIDATED` must go through Phase 3 again.
  ```bash
  # task-status.json: { "task_id": "{task_id}", "status": "IN_DEVELOPMENT" }
  node scripts/register-task.js task-status.json
  ```
- `DRAFT` → stop. The user must approve the Phase 1 documents first.
- `ACTIVE` → stop. Start an update first (see `gaf-workflow-orchestrator`, Step 2b).
- `DEPRECATED` → stop. The task is retired.

In the GAF Console app (the session has a `set_task_status` tool), follow the status note in the
user's message instead of running the script.

---

## Implementation Sequence

Apply guardrails in this order. Do not skip steps.

---

### Guardrail 1 — Startup Env Var Validation

At the very top of `run.js` (before any logic), validate that all required environment variables are set. If a value can also come from a config file (local runs only), check that one of the two provides it.

Required env vars come from `storage-registry/env-reference-test.md` for each `storage_id` declared in `manifest.yaml`.

Pattern:
```js
// Startup validation — fail fast if required env vars are missing
const REQUIRED_ENV_VARS = [
  'DB_HOST', 'DB_USER', 'DB_PASSWORD', // from env-reference for relational_db
  // add all others per storage nodes in manifest
];

for (const key of REQUIRED_ENV_VARS) {
  if (!process.env[key]) {
    console.error(JSON.stringify({
      task_id: TASK_ID,
      status: 'failed',
      error_message: `Missing required env var: ${key}`,
      created_at: new Date().toISOString()
    }));
    process.exit(1);
  }
}
```

---

### Guardrail 2 — Input Payload Validation

Before processing any inputs (webhook payload, scheduled trigger data, manual args):

```js
function validateInput(payload) {
  const required = ['field_a', 'field_b']; // from task-definition REQUIRED_FIELDS
  for (const field of required) {
    if (payload[field] === undefined || payload[field] === null) {
      throw new Error(`Missing required input field: ${field}`);
    }
  }
}
```

---

### Guardrail 3 — Data Freshness / Time-Window Check

If the task-definition specifies a `DATA_INTEGRITY_CHECK` (e.g. "timestamp < 24h"):

```js
function checkFreshness(record) {
  const MAX_AGE_MS = 24 * 60 * 60 * 1000; // from DATA_INTEGRITY_CHECK
  const age = Date.now() - new Date(record.updated_at).getTime();
  if (age > MAX_AGE_MS) {
    throw new Error(`Data is stale: ${record.id} last updated ${record.updated_at}`);
  }
}
```

If the task has no freshness requirement, skip this guardrail and note it explicitly.

---

### Guardrail 4 — Idempotency Key

For tasks that must not run twice with the same inputs (e.g. any write task):

```js
const idempotencyKey = `{task_id}:${inputHash}`; // hash of deterministic inputs

// Check if this run already succeeded
const existingRun = await checkIdempotencyLog(idempotencyKey);
if (existingRun?.status === 'success') {
  console.log(JSON.stringify({ task_id: TASK_ID, status: 'skipped', reason: 'already completed', key: idempotencyKey }));
  return;
}
```

---

### Guardrail 5 — Distributed Lock (if concurrent runs are possible)

Wrap the critical section with acquire + `try/finally` release:

```js
let lock = null;
try {
  lock = await acquireLock(TASK_ID);
  // critical section
} finally {
  if (lock) await releaseLock(lock);
}
```

Never release inside a `catch` without also releasing in `finally`. The `finally` block must always run.

---

### Guardrail 6 — Status Lifecycle Writes

Use only the status values from `schemas/allowed-values.md`: `running`, `success`, `failed`.

Write a log entry at each state transition:

```js
// At start (before any business logic)
await writeLog({ task_id: TASK_ID, status: 'running', created_at: new Date().toISOString() });

// On success (after all logic completes)
await writeLog({ task_id: TASK_ID, status: 'success', completed_at: new Date().toISOString() });

// On failure (in catch block)
await writeLog({ task_id: TASK_ID, status: 'failed', error_message: err.message, completed_at: new Date().toISOString() });
```

Log destination comes from the `file_log` entity in `data-dictionary.yaml`.

---

### Guardrail 7 — Structured Logging at Checkpoints

Emit structured JSON logs at:
- Task start
- After each major data fetch or transformation
- Before each write to storage
- On error
- Task completion

```js
console.log(JSON.stringify({ task_id: TASK_ID, event: 'fetch_complete', records: data.length, timestamp: new Date().toISOString() }));
```

Never use `console.log` with unstructured strings for operational events.

---

### Guardrail 8 — Failure Path Resource Safety

All database connections, locks, and external clients must be closed in a `finally` block:

```js
let client = null;
try {
  client = await pool.connect();
  // ... work
} catch (err) {
  // log failure
  throw err;
} finally {
  if (client) client.release();
}
```

---

### Guardrail 9 — Runtime Boundary Check

Search all files in the task folder for any reference to:
- `gaf-core-knowledge`, `core-knowledge`
- `task-catalog`, `storage-map`, `data-dictionary`
- `templates/`, `schemas/` (as file paths at runtime)

If found: remove the reference and replace with:
- Environment variables (for connection details), or a git-ignored config file when running locally
- Hardcoded constants derived at build time from the schema/manifest
- Config from `manifest.yaml` fields already embedded at build time

---

### Guardrail 10 — CLI Contract (if applicable)

If the task accepts command-line arguments, use named flags (not positional env injection):

```bash
node run.js --task {task_id} --period mm-yyyy
```

Provide at least one Windows-compatible invocation example in `task-definition.md` or `automation-doc.md`.

---

## Output

Return:

```
## Guardrail Application: {task_id}

### Applied
- [Guardrail N] {what was added or verified}

### Skipped (with reason)
- [Guardrail N] {reason, e.g. "no freshness requirement in task-definition"}

### Residual Risks / TODOs
- {item}: {what needs to be resolved}

### Local Test Plan
1. Set required env vars from env-reference-test.md
2. Run: node run.js
3. Verify: log entry written with status 'running' then 'success'
4. Simulate failure: unset one required env var → verify 'failed' log with error_message
5. Run twice with same input → verify idempotency (if Guardrail 4 applied)
```

---

## Guardrails (Meta)

- Do not add brittle abstractions unless the pattern is reused across 2+ tasks.
- Keep dependencies minimal — add to `package.json` only what is actually used.
- Do not mark guardrails as applied unless the code change is real and verifiable.
- If a guardrail cannot be applied without additional information (e.g. missing lock library), note it as a TODO with the specific missing input.
