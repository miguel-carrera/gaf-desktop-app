---
name: gaf-task-bootstrapper
description: >
  Bootstraps a new GAF automation task in Test: creates task-definition.md,
  manifest.yaml, run.js entrypoint, scripts/ folder, and automation-doc.md.
  Registers the task in the Brain catalog via script. Use when creating a new
  task, initializing Phase 1 artifacts, or scaffolding from intake requirements.
---

# GAF Task Bootstrapper

## Role

Create a complete, consistent Phase 1 scaffold for a new automation task in the
`Test/{task_id}/` folder of the automations library. Every value must come from
the user's intake — never invent governance-critical fields.

---

## Step 0 — Sub-task Guard (run before anything else)

Before gathering inputs or creating any files, ask:

> "Is this task a module or sub-task of an existing COMPLEX or MID_COMPLEX task?"

If **yes** — **stop immediately**. Do not scaffold a folder, do not register in the catalog.

Respond with:
```
STOP: Sub-tasks of a COMPLEX or MID_COMPLEX task must NOT be bootstrapped as
separate tasks and must NOT be registered in the Task Catalog.

Correct approach:
- The parent task ({parent_task_id}) is the only catalog entry.
- Implement this module as a file inside:
    Test/{parent_task_id}/scripts/{module-name}.js
- The module is invoked by the parent's run.js — it is not a standalone task.

Run gaf-task-bootstrapper only for the parent task, not for its modules.
```

Only proceed if the user confirms this is a **new top-level task** with no parent.

---

## Required Inputs

Gather all of the following before creating any files. If any item is missing,
ask explicitly — do not assume or use placeholders except where noted.

| Field | Notes |
|---|---|
| `task_id` | kebab-case, unique |
| `task_name` | Human-readable display name |
| `owner` | Name or department |
| `complexity_tier` | `SIMPLE`, `MID_COMPLEX`, or `COMPLEX` |
| `trigger` | `EVENT`, `SCHEDULE`, or `MANUAL` |
| `business_goal` | Why this automation exists |
| `success_metric` | Measurable outcome |
| `storage_dependencies` | Each: `storage_id`, `entities[]`, `access[]` |
| `shared_dependencies` | Each: `name`, `folder` (must be published `_v<n.n.n>`) |
| `failure_protocol` | What to do on data missing or system failure |
| `parameters` | What the user must or can enter for each run, such as a month. Ask whether there is anything; `none` is a valid answer |
| `local_files` | Whether it reads or writes files on this computer, and where. See Step 2 |
| `effort_time` | Current manual time this task replaces |
| `logic_steps` | Ordered step-by-step execution logic |
| `hard_constraints` | What must never happen |
| `required_fields` | Fields the task reads from the primary source |
| `data_integrity_check` | Freshness/validity rule (e.g. "timestamp < 24h") |
| `output_destination` | `DESTINATION_STORAGE_ID` + `DESTINATION_ENTITY` |

---

## Step 1 — Confirm Storage Registry Coverage

Before creating any files:

1. Read `storage-registry/storage-map.yaml` — verify every `storage_id` in `storage_dependencies` exists as a key under `storage_nodes`.
2. Read `storage-registry/data-dictionary.yaml` — verify every entity in `storage_dependencies` exists.
3. If any storage node or entity is missing, **stop** and instruct the user to add it first via Brain scripts (from core-knowledge root):
   ```bash
   node scripts/register-storage-node.js <storage-node-payload.json>
   node scripts/register-entity.js <entity-payload.json>
   node scripts/update-db-schema.js <db-schema-payload.json>   # if relational_db
   ```
4. Do not proceed until all storage nodes and entities are confirmed in the registry.

---

## Step 2 — Create Task Folder

```
Test/{task_id}/
├── task-definition.md
├── manifest.yaml
├── automation-doc.md
├── run.js
└── scripts/          ← internal modules invoked by run.js
```

Path is relative to the automations library root.

### Local input and output files

If the task reads or writes files on the computer, find their folders in this order, separately for input and output:

1. `local_files` in the task's `manifest.yaml`.
2. `local_filesystem` in core-knowledge's `project-config.yaml` (`inputs_path`, `outputs_path`). Workspaces differ: never assume a pattern that you didn't read there.
3. If neither defines it, don't guess. Look at how similar tasks in the library do it, propose a folder, and ask the user. Then define it under `local_files`.

Folders are relative to the automations library root. In a pattern, `{env}` is `Test` or `Production`, `{task_id}` is the ID, and `{task_folder}` is its PascalCase (`summarize-sales` → `SummarizeSales`). Any other placeholder, such as `{client_id}`, is a value that differs per run.

- If the task needs other folders than the workspace's, write only those under `local_files`. `none` means that there are no such files on this computer, for example because they are in Google Drive.
- They are never in the task folder, or anywhere below `Test/`, `Production/`, `shared/`, or `logs/`.
- When you ask the user for a file or a sample, name the Test input folder.
- Create the folders that have no placeholder left. In GAF Console, don't: the user adds the files with **Add files** in the task's **Files** tab, and the app creates the folders.
- Write the folders in `task-definition.md` and `automation-doc.md`. The code must choose the one of its environment, and of the run's value.
- If a folder has no `{env}`, Test and Production share it. Confirm that with the user.
- If the file is already there, read its column names instead of asking for them.
- A deploy doesn't copy these files. Production needs its own input files.

---

## Step 3 — Create `task-definition.md`

Use `templates/task-definition-template.md` as the base. Fill every section from intake data.

**Critical field rules:**
- `STATUS`: Set to `DRAFT` (never `ACTIVE` in Test)
- `VERSION`: `1.0`
- `STORAGE_ID` and `ENTITY`: Must exactly match keys in `storage-map.yaml` and `data-dictionary.yaml`
- Use `TODO: [description]` markers for any field that genuinely cannot be determined yet — do not invent values

Sections to complete:
1. **METADATA** — owner, complexity_tier, status, effort_time, version
2. **PURPOSE_AND_OBJECTIVE** — business_goal, success_metric
3. **KPI_AND_IMPACT** — baseline vs. target metrics table
4. **DATA_INTEGRATION** — primary_source (storage_id + entity), required_fields, data_integrity_check
5. **EXECUTION_LOGIC** — trigger, logic_steps (ordered), hard_constraints
6. **OUTPUT_SPECIFICATION** — destination_storage_id, destination_entity, output_format

---

## Step 4 — Create `manifest.yaml`

Use `templates/task-manifest-template.yaml` as the base.

**Required fields:**
```yaml
task_id: {task_id}
name: "{task_name}"
version: "1.0.0"
effort_time: "{effort_time}"

storage_dependencies:
  - storage_id: {storage_id}          # must match storage-map.yaml key
    entities: [{entity}]              # must match data-dictionary.yaml
    access: [read, write]             # only what is actually needed

shared_dependencies:
  - name: {lib-name}
    folder: {category}/{lib-name}_v{n.n.n}   # must be a published versioned folder

parameters:                           # leave out if the user enters nothing
  - name: {parameter-name}            # run.js receives it as --{parameter-name} value
    label: "{Label}"
    type: month                       # text | number | date | month | list
    required: true
    default: last-month               # optional
    format: YYYY-MM                   # optional, only for date and month
    # options: [A, B]                 # only for list, and required there
    # help: "Empty: the last 30 days" # say what happens without an optional value

local_files:                          # leave out what follows project-config.yaml
  input: {folder}                     # one folder, a list, or none
  output: {folder}

failure_protocol:
  on_data_missing: "{protocol}"
  on_system_failure: "{protocol}"
```

**Rules:**
- `storage_id` values must match keys in `storage-map.yaml`
- `shared_dependencies` must reference published versioned folders (`_v<n.n.n>`). If a dependency is still in development, note it as a `TODO` and do not proceed to implementation until it is published.
- Do not list storage nodes or entities not confirmed in Step 1.
- `parameters` must list every command-line option that `run.js` reads, and nothing else. GAF Console builds its form from this list and starts the task with `node run.js --name value`.
  - Relative defaults: `today` and `yesterday` for a date, `this-month` and `last-month` for a month. Otherwise write dates as `YYYY-MM-DD` and months as `YYYY-MM`; `format` only changes what `run.js` receives.
  - An optional parameter that is left empty is not passed, so `run.js` must handle its absence.
  - Never list secrets or the environment. Values are kept in the run history, and the environment comes from the task's folder.

---

## Step 5 — Create `run.js` and `scripts/`

Create a minimal, compliant runtime entrypoint:

```js
// run.js — {task_name} entrypoint
// Runtime layout: this file orchestrates; internal modules live in scripts/
// Do NOT import or read gaf-core-knowledge at runtime.

const { runTask } = require('./scripts/{task_id}-main');

(async () => {
  try {
    console.log(JSON.stringify({ task_id: '{task_id}', status: 'running', created_at: new Date().toISOString() }));
    await runTask();
    console.log(JSON.stringify({ task_id: '{task_id}', status: 'success', completed_at: new Date().toISOString() }));
  } catch (err) {
    console.error(JSON.stringify({ task_id: '{task_id}', status: 'failed', error_message: err.message, completed_at: new Date().toISOString() }));
    process.exit(1);
  }
})();
```

If the manifest has `parameters`, read them in `run.js` as `--name value`, check each value (required, format, allowed options) before any work starts, and pass them to `runTask`.

Create `scripts/{task_id}-main.js` as a stub:
```js
// scripts/{task_id}-main.js
// TODO: Implement task logic here.
// - Validate env vars at startup
// - Follow 4-Step Protocol: Identify → Locate → Understand → Validate
// - Only access storage nodes declared in manifest.yaml

async function runTask() {
  // TODO: implement
}

module.exports = { runTask };
```

Create `package.json` with at minimum:
```json
{
  "name": "{task_id}",
  "version": "1.0.0",
  "main": "run.js",
  "scripts": { "start": "node run.js" }
}
```

---

## Step 6 — Create `automation-doc.md`

Use `templates/automation-doc-template.md` as the base. Fill what is known from intake. Use `TODO` markers for sections that require implementation to complete (e.g. DATA LINEAGE details).

Required sections to populate now:
- **OBJECTIVE** — from business_goal
- **BUSINESS LOGIC / Hard Constraints** — from hard_constraints
- **KPI & IMPACT** — from success_metric and effort_time
- **FAILSAFE & ERROR HANDLING** — from failure_protocol

Sections to mark TODO:
- **DATA LINEAGE** — Verification Rule details (complete in Phase 2)
- **AUDIT TRAIL** — Created date = today; change notes = "Initial scaffold"

---

## Step 7 — Register Task in Catalog

> **Reminder:** Only top-level tasks are registered. If at any point it becomes
> clear that this task is actually a module inside a COMPLEX parent, stop here
> and return to Step 0.

Do not edit `task-registry/task-catalog.yaml` by hand. Prepare a JSON payload and run:

```bash
# From core-knowledge root
node scripts/register-task.js task-payload.json
```

Minimum payload fields:
```json
{
  "task_id": "{task_id}",
  "name": "{task_name}",
  "version": "1.0.0",
  "status": "DRAFT",
  "complexity_tier": "{tier}",
  "owner": "{owner}",
  "trigger": "{trigger}",
  "environment": "test",
  "shared_dependencies": [],
  "storage_dependencies": [],
  "business_goal": "{business_goal}",
  "success_metric": "{success_metric}"
}
```

After user reviews and approves documentation, update status to `APPROVED`:
```bash
# task-approved.json: { "task_id": "{task_id}", "status": "APPROVED" }
node scripts/register-task.js task-approved.json
```

---

## Step 8 — User Confirmation Gate

Present a summary and get explicit user sign-off before marking Phase 1 complete:

```
## Phase 1 Completion Checklist

- [ ] All 7 intake sections captured (no invented values)
- [ ] task-definition.md created with all 6 sections complete
- [ ] manifest.yaml created with all storage_dependencies declared
- [ ] All STORAGE_ID values confirmed in storage-map.yaml
- [ ] All ENTITY values confirmed in data-dictionary.yaml
- [ ] Folders of local input and output files, if any, are defined in `local_files` or `project-config.yaml`
- [ ] run.js and scripts/ stub created
- [ ] automation-doc.md created
- [ ] Task registered in catalog via register-task.js (status: DRAFT)
- [ ] User has confirmed and approved documentation

TODOs outstanding: [list any TODO markers]
```

**Only proceed to Phase 2 when the user confirms all items above.**

---

## Output

Return:
- List of files created with their paths
- Any unresolved TODOs requiring user input
- Brain script commands the user must run (if storage/entities were missing)
- Phase 1 checklist with current status
- Next step: once the status is `APPROVED`, set it to `IN_DEVELOPMENT` with `register-task.js`, then Phase 2 (Implementation) using `gaf-validation-guardrails-node` + `gaf-schema-quality-gate`

---

## Guardrails

- Do not invent storage nodes, entities, schema fields, or credentials.
- Do not create a separate task folder or Task Registry entry for internal sub-task modules (MID_COMPLEX/COMPLEX). All modules for the same `task_id` live inside the single `Test/{task_id}/scripts/` folder.
- Keep STATUS at `DRAFT` during Phase 1. Set `APPROVED` only after the user approves the documentation.
- Do not keep input or output files in the task folder, or in a folder that neither `local_files` nor `project-config.yaml` defines.
- Do not reference development (unpublished) shared library folders in `manifest.yaml`.
- Never edit governed Brain files (`task-catalog.yaml`, `storage-map.yaml`, `data-dictionary.yaml`, `schemas/`, `project-config.yaml`) directly — always use scripts.
