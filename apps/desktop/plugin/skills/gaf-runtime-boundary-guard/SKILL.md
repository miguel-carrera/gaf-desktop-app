---
name: gaf-runtime-boundary-guard
description: >
  Detects and eliminates runtime coupling to gaf-core-knowledge files. Enforces
  the rule that core-knowledge is build-time only: no runtime reads of storage-map,
  data-dictionary, task-catalog, schemas, templates, or any other core-knowledge
  file. Use during Phase 2 implementation review and before Phase 3 validation.
---

# GAF Runtime Boundary Guard

## Role

Ensure automation runtime code is self-contained. Core-knowledge is the Brain —
it is consulted at build time only. At runtime, the automation uses environment
variables and manifest settings. Any direct runtime read of core-knowledge is a
boundary violation and a deployment blocker.

---

## The Boundary Rule

```
BUILD TIME → may read gaf-core-knowledge (design, docs, templates, schemas)
RUN TIME   → must NOT read gaf-core-knowledge (no file reads, no imports, no path references)
```

Runtime code must use:
- **Environment variables** for all connection details (from `env-reference-test.md` at build time → embedded as `process.env.VAR` at runtime), or a git-ignored config file in the automations library when running locally
- **Manifest fields** baked into code at build time (e.g. table names, entity ids)
- **Runtime resources** only (database connections, APIs, object stores)

---

## Required Inputs

- `task_id`
- All runtime files: `run.js`, all files under `scripts/`, any shared library files the task imports

---

## Step 1 — Scan for Direct Path References

Search all runtime files for string patterns that reference core-knowledge:

**Patterns to detect:**
```
gaf-core-knowledge
core-knowledge
task-catalog
task-catalog.yaml
storage-map
storage-map.yaml
data-dictionary
data-dictionary.yaml
data-dictionary.md
allowed-values
allowed-values.md
db-tables.sql
templates/
prompts/
brain-write-policy
env-reference
```

**Search method:**
- `require()` or `import` statements
- `fs.readFile`, `fs.readFileSync`, `fs.promises.readFile`
- `path.join`, `path.resolve` with any of the above patterns
- Hardcoded relative or absolute file paths containing the patterns
- Dynamic `require(variable)` where the variable could hold a core-knowledge path

For each match: record file name, line number, the exact expression found.

---

## Step 2 — Scan for Implicit Coupling

Detect indirect coupling patterns that are not obvious path references:

- **Hardcoded schema values** — column names, table names, or field lists copied verbatim from `db-tables.sql` into runtime code without env var or config abstraction. These are allowed (values baked in at build time) as long as they do not re-read the file at runtime.
- **Hardcoded registry values** — `storage_id` strings, entity names, or connection strings copied from `storage-map.yaml` into source code. Allowed if used as constants; not allowed if fetched from the file at runtime.
- **Template file reads** — any code that reads `.md` or `.yaml` files from a `templates/` path at runtime.

Distinguish:
- `const TABLE_NAME = 'my_table';` → **allowed** (baked in at build time)
- `const schema = JSON.parse(fs.readFileSync('../../gaf-core-knowledge/schemas/db-tables.sql'))` → **violation**

---

## Step 3 — Classify Each Finding

| Severity | Definition |
|---|---|
| **Critical** | Runtime file read, import, or dynamic require of any core-knowledge file. Deployment blocker. |
| **Warning** | Hardcoded path string that references core-knowledge but is not executed at runtime (e.g. in a comment or dead code branch). |
| **Info** | Value copied from core-knowledge at build time and baked in as a constant — compliant, just worth noting for traceability. |

---

## Step 4 — Propose Replacements for Critical Violations

For each Critical violation, provide the exact fix:

**Pattern: reads storage-map.yaml at runtime to get connection details**
```js
// VIOLATION
const map = yaml.parse(fs.readFileSync('../../gaf-core-knowledge/storage-registry/storage-map.yaml'));
const host = map.storage_nodes.relational_db.host;

// FIX
const host = process.env.DB_HOST; // set from env-reference-test.md at build time
```

**Pattern: reads data-dictionary at runtime to get field list**
```js
// VIOLATION
const dict = require('../../gaf-core-knowledge/storage-registry/data-dictionary.yaml');
const fields = dict.entities.find(e => e.entity_id === 'my_table').fields.map(f => f.name);

// FIX
const FIELDS = ['field_a', 'field_b', 'field_c']; // baked in at build time from data-dictionary.yaml
```

**Pattern: reads task-catalog at runtime to find task metadata**
```js
// VIOLATION
const catalog = yaml.parse(fs.readFileSync('../../gaf-core-knowledge/task-registry/task-catalog.yaml'));

// FIX — remove entirely. Task metadata belongs in manifest.yaml or task-definition.md,
// read at build time; at runtime use the baked-in constants from those artifacts.
```

---

## Output

```
## Runtime Boundary Guard: {task_id}

### Result: COMPLIANT | NON-COMPLIANT

### Critical Violations (deployment blockers)

| File | Line | Expression | Fix |
|---|---|---|---|
| {file} | {line} | {exact code} | {replacement} |

### Warnings

| File | Line | Note |
|---|---|---|

### Info (compliant, noted for traceability)

| File | Constant | Source definition |
|---|---|---|

### Summary
Critical: {n}
Warnings: {n}
Next step: {apply fixes and re-run | proceed to gaf-phase3-validation-runner}
```

---

## Guardrails

- Prefer minimal changes: replace file reads with env vars or baked-in constants rather than adding new config layers.
- If the violation is in a shared library file (not task-specific), escalate — the fix may require a new published version of the library (`node scripts/publish-library.js`).
- Ambiguous cases (e.g. a variable path that might or might not reference core-knowledge at runtime) → classify as Critical and require the developer to confirm it is dead code before downgrading.
- Do not allow "it only reads at startup" as an exception. Startup is runtime.
