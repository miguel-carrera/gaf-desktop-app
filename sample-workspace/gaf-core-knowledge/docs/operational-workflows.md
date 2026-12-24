# The 5 Operational Workflows

---

## 0. Local Filesystem Conventions

Files that an automation reads or writes on the computer belong in folders under the **automations library root** — the project folder that contains `Test/`, `Production/`, `shared/`, and `logs/`. The folder name is project-specific; resolve it via `AUTOMATIONS_LIBRARY_PATH` or `AUTOMATIONS_LIBRARY_DIRNAME` (see `scripts/config.js`).

### Which folders a task uses

Input and output are decided separately, in this order:

1. **The task:** `local_files` in its `manifest.yaml`, if it has the `input` or `output` in question.
2. **The workspace:** `local_filesystem` in `project-config.yaml` (`inputs_path`, `outputs_path`).
3. **Not defined:** never guess a folder. Read the task's documents and code, or ask the user, and then define it in one of the two places above.

Define the usual pattern for the workspace, and use `local_files` only for a task that differs from it.

### The workspace's pattern

New workspaces start with this one:

```yaml
local_filesystem:
  inputs_path: "work/{env}/input/{task_folder}"
  outputs_path: "work/{env}/output/{task_folder}"
```

For `task_id: reporting-client-dashboard`, that gives:

```
work/Test/input/ReportingClientDashboard/      ← user drops input files here
work/Test/output/ReportingClientDashboard/     ← automation writes outputs here
work/Production/input/ReportingClientDashboard/
work/Production/output/ReportingClientDashboard/
```

A path can also be `none`, if the workspace's tasks normally have no such files on this computer. To change the pattern, use the script. It only changes the paths that are in the payload:

```bash
# local-files.json: { "local_filesystem": { "outputs_path": "work/{env}/{client_id}/{task_id}" } }
node scripts/update-project-config.js local-files.json
```

### A task's own folders

```yaml
# manifest.yaml
local_files:
  input: [imports/zalando, imports/channel-engine]
  output: none
```

- A value is one folder, a list of folders, or `none`: the task has no such files on this computer, for example because they are in Google Drive.
- What the manifest leaves out follows the workspace's pattern.

### Placeholders

| Placeholder | Meaning |
|---|---|
| `{env}` | `Test` (NODE_ENV unset or `test`) · `Production` (NODE_ENV=`production`); the names come from `local_filesystem → env_values` |
| `{task_id}` | The task's ID, such as `inventory-forecast` |
| `{task_folder}` | PascalCase of `task_id` — remove hyphens, capitalise each word |
| Any other, such as `{client_id}` | A value that differs per run. Use lowercase letters, digits, and `_` |

### Rules

1. **Stay inside the library** — folders are relative to its root, use `/`, and have no `..`. They never start with `Test/`, `Production/`, `shared/`, `logs/`, or a placeholder.
2. **Never keep data in the task folder** — a deploy would copy it to Production.
3. **Keep Test and Production apart** — use `{env}`. A folder without it is shared by both, so say in the task definition why that is right.
4. **Do not use ad-hoc drop folders** — a folder that the code uses must be defined in the manifest or in `project-config.yaml`.
5. **The code must match the definition** — it resolves the folder from the active environment, the `task_id`, and the run's values. It can't read `project-config.yaml` at runtime, so check both when either changes.
6. **Create the folders during the Phase 1 scaffold**, for Test and Production. A folder with a placeholder such as `{client_id}` is created when its first value is known.

---

The Gitarius Automation Framework operates through five distinct operational workflows that govern the entire lifecycle of an automation, from initial registration to execution. Each workflow has clear step-by-step procedures.

> **📋 Related Documentation:**
> - **3-Phase Process:** See [3-phase-process.md](./3-phase-process.md) for the detailed development lifecycle (Phase 1, 2, 3)
> - **Intake Mapping:** See [intake-to-artifacts.md](./intake-to-artifacts.md) for detailed Phase 1 guidance
> - **Agent Workflow:** See [prompts/agent-workflow.md](../prompts/agent-workflow.md) for the 4-Step Protocol
> - **Brain registry writes:** See [brain-write-policy.md](./brain-write-policy.md) — do not edit catalog, storage map, data dictionary YAML, project-config, or schemas by hand; use `scripts/` from the core-knowledge root

**Script convention:** All commands below are run from the **core-knowledge root** (the folder that contains `scripts/` and `task-registry/`), unless noted.

---

## 1. Register a Task (The Intake)

**Purpose:** Formally onboard a new automation requirement before any implementation begins.

### Step-by-Step Process

1. **Task Owner submits requirements:**
   - Complete description including objectives, inputs/outputs, and reasoning
   - All 7 intake sections (see [intake-to-artifacts.md](./intake-to-artifacts.md)):
     - Identification (Task Name, Owner, Complexity Tier)
     - Purpose (Objective, Business Goal)
     - Source of Truth (Required data points, USoT location, verification rules)
     - Logic & Trigger (Trigger type, step-by-step logic, hard constraints)
     - Output (Destination, output format)
     - Error Handling (Failure protocol)
     - Benchmarks (Success criteria)

2. **Create formal record (Task Registry):**
   - Document requirements in a structured format and assign `task_id`
   - Prepare a JSON payload (see `scripts/task-payload.example.json`) with at least: `task_id`, `name`, `version`, `status` (`DRAFT`), `complexity_tier`, `owner`, `trigger`, `environment`, `shared_dependencies`, `storage_dependencies`, `business_goal`, `success_metric`
   - Register via script (do not edit `task-catalog.yaml` by hand):
     ```bash
     node scripts/register-task.js <task-payload.json>
     ```
   - After sign-off, update status to **APPROVED** with a partial payload:
     ```bash
     # task-payload-approved.json: { "task_id": "my-task", "status": "APPROVED" }
     node scripts/register-task.js task-payload-approved.json
     ```
     Changing the status also updates `STATUS` in the task's `task-definition.md`, if the task folder exists.

3. **Verify prerequisites (Storage Registry & schemas):**
   - Ensure storage nodes exist in `storage-registry/storage-map.yaml` (read-only check, or add via script):
     ```bash
     node scripts/register-storage-node.js <storage-node-payload.json>
     ```
   - Ensure entities exist in `storage-registry/data-dictionary.yaml` (canonical; regenerates `data-dictionary.md`):
     ```bash
     node scripts/register-entity.js <entity-payload.json>
     ```
   - For relational tables, keep `schemas/db-tables.sql` in sync:
     ```bash
     node scripts/update-db-schema.js <db-schema-payload.json>
     ```
   - See [brain-write-policy.md](./brain-write-policy.md) and `scripts/README.md` for payload shapes

### Result

A formally registered task added to the Task Registry with status **DRAFT** (or **APPROVED** after sign-off). The task is documented and ready to proceed to the "Automate" workflow.

### Reference

For detailed mapping of requirements to artifacts, see [intake-to-artifacts.md](./intake-to-artifacts.md).

---

## 2. Automate a Task (The Implementation)

**Purpose:** Transform a registered task into a functional GAF-compliant automation using the 3-Phase Process.

### Step-by-Step Process

Follow the **3-Phase Process** (see [3-phase-process.md](./3-phase-process.md) for complete details):

#### Phase 1: Intake & Documentation
1. Create task folder: `Test/{task_id}/` (relative to automations library root)
2. Create `task-definition.md` using `templates/task-definition-template.md`
3. Create `manifest.yaml` using `templates/task-manifest-template.yaml`
4. Map all data sources via Brain scripts (not manual YAML/Markdown edits):
   - Storage nodes: `node scripts/register-storage-node.js <storage-node-payload.json>`
   - Entities: `node scripts/register-entity.js <entity-payload.json>`
   - Relational DDL: `node scripts/update-db-schema.js <db-schema-payload.json>`
   - Optional: `node scripts/render-data-dictionary.js` if you need to refresh the human-readable `.md` without changing entities
5. Get user confirmation that documentation is complete

#### Phase 2: Implementation
First set the status from **APPROVED** to **IN_DEVELOPMENT** with `register-task.js` (`{ "task_id": "my-task", "status": "IN_DEVELOPMENT" }`).

1. Follow the **4-Step Protocol** (see [prompts/agent-workflow.md](../prompts/agent-workflow.md)):
   - **Step 1:** Identify the Task (Read manifest and task-definition)
   - **Step 2:** Locate the Data (Consult storage-map.yaml)
   - **Step 3:** Understand the Entity (Use `storage-registry/data-dictionary.yaml`; human view: generated `data-dictionary.md`)
   - **Step 4:** Validate the Schema (Check `schemas/db-tables.sql` and `schemas/allowed-values.md` before reading/writing)
2. **Check project config:** Read `project-config.yaml` for `automation_runtime` and `automation_language`. To change project defaults, use `node scripts/update-project-config.js <project-config-payload.json>` — do not edit `project-config.yaml` by hand.
3. Implement automation code in test folder
   - For MID_COMPLEX and COMPLEX tasks, implement all internal simple sub-task modules that belong to the same `task_id` inside this single folder (as separate files/functions). Do **not** create additional `test/{sub_task_id}/` folders or new Task Registry entries for these internal simple sub-task modules unless they are meant to be reused as standalone tasks across multiple workflows.
   - Standard Node runtime layout is required per task folder: use `run.js` as the orchestrator entrypoint and place internal modules/subtasks under `scripts/` (invoked from `run.js`).
   - Environment selection (`test` vs `production`) must **not** be passed as a runtime parameter (e.g., CLI flag). Automations must derive the environment exclusively from the folder structure in the Automation Library: `Test/{task_id}` implies `test`, and `Production/{task_id}` implies `production`. Use this inferred environment for storage connections and logging.
4. Create `automation-doc.md` using `templates/automation-doc-template.md`
5. Test in test environment

#### Phase 3: Validation & Testing
1. Run validation checklist using `templates/validation-checklist-template.md`
2. Verify compliance:
   - Storage registry compliance
   - Schema compliance
   - No hardcoded secrets
   - Scope limited to declared entities
3. Test success criteria and failure protocols
4. Sign off validation checklist
5. Set the status to **VALIDATED** with `register-task.js` (`{ "task_id": "my-task", "status": "VALIDATED" }`)

### Critical Constraints

- **Declarative Access:** Only use storage nodes/entities declared in manifest
- **USoT Only:** All data must come from Unified Source of Truth
- **Schema Validation:** Validate all writes against schemas
- **No Hardcoded Secrets:** Use environment variables, or a git-ignored config file when running locally (see [3-phase-process.md](./3-phase-process.md))
- **Runtime Self-Contained:** Automations must run without core-knowledge. Use core-knowledge at build time; at runtime, use env vars for connections (or a local config file). No imports or reads of core-knowledge files at runtime.

### Result

The task status is **IN\_DEVELOPMENT** during the build, and **VALIDATED** once Phase 3 passes. A completed automation script or agent, validated and ready for deployment.

### Reference

- **Complete 3-Phase Process:** [3-phase-process.md](./3-phase-process.md)
- **4-Step Protocol:** [prompts/agent-workflow.md](../prompts/agent-workflow.md)
- **Validation Checklist:** [templates/validation-checklist-template.md](../templates/validation-checklist-template.md)

---

## 3. Improve an Automation (The Evolution)

**Purpose:** Update an existing automation with new restrictions, refined logic, or changes in data sources to keep it synchronized with evolving business needs.

### Step-by-Step Process

1. **Identify what needs improvement:**
   - Review automation performance and business requirements
   - Identify changes needed:
     - New restrictions or constraints
     - Refined logic or business rules
     - Changes in data sources (new entities, different storage nodes)
     - Updated failure protocols
     - Modified success criteria

2. **Set the status before changing any file**, with `register-task.js`. `deploy-task.js` checks only the status, so a changed task that is still **VALIDATED** could be deployed without a new validation:
   - **VALIDATED** (not deployed yet): set **IN_DEVELOPMENT**
   - **ACTIVE** (in production): set **DRAFT** with `"environment": "test"`. After the documentation is approved, set **APPROVED**, then **IN_DEVELOPMENT**. Production keeps running the old version until the deploy, and the catalog keeps showing it in the task's `production` record

3. **Update documentation (Phase 1 artifacts):**
   - Update `task-definition.md` with new requirements
   - Update `manifest.yaml` if storage_dependencies change
   - Update `automation-doc.md` with new logic or constraints
   - If data sources change, update the Brain registry via scripts first (`register-storage-node.js`, `register-entity.js`, `update-db-schema.js` as needed; see [brain-write-policy.md](./brain-write-policy.md))

4. **Re-implement (Phase 2):**
   - Update code in `Test/{task_id}/`
   - Follow 4-Step Protocol again to ensure changes align with storage registry
   - Test changes in test environment

5. **Re-validate (Phase 3):**
   - Run validation checklist again
   - Verify all changes comply with framework rules
   - Test updated success criteria and failure protocols
   - Set the status to **VALIDATED** again; deploying requires it, also for a task that is already in production

6. **Version management:**
   - Update VERSION in `task-definition.md`
   - Document changes in `automation-doc.md` (AUDIT TRAIL section)
   - Update `last_modified` date

### Giving up an update

If the update is no longer wanted, make the catalog describe the live version again:

```bash
node scripts/cancel-update.js <task_id>
```

Do not set **ACTIVE** by hand; `register-task.js` refuses it. The copy in `Test/` keeps its changes, so replace it with a copy of the production folder if the next update should not start from them.

### Retiring a task

Set **DEPRECATED** with `register-task.js`. This also retires the live version, even in the middle of an update. Stop its scheduler or trigger separately.

### Important Notes

- **If in Production:** Changes must go through test environment first, then redeploy
- **Breaking Changes:** If storage_dependencies change, manifest must be updated
- **Schema Changes:** If schemas change in Brain, all automations using those schemas need updates
- **Backward Compatibility:** Consider impact on existing runs and data

### Result

An improved automation that remains synchronized with business needs and framework requirements.

### Reference

- **3-Phase Process:** [3-phase-process.md](./3-phase-process.md) (re-apply all phases)
- **Declarative Governance:** See [concepts.md](./concepts.md) for how Brain changes flow to automations

---

## 4. Deploy a Task (The Graduation)

**Purpose:** Formally promote a validated automation from test environment to production, making it available for live operational use.

### Prerequisites

- ✅ Phase 3 validation completed and passed
- ✅ Validation checklist signed off
- ✅ All success criteria met
- ✅ Automation tested and working in test environment
- ✅ Task exists under `Test/{task_id}/` in the automations library
- ✅ All `manifest.yaml` shared dependencies are **published** (folder names end with `_v<n.n.n>`); if not, publish first:
  ```bash
  node scripts/publish-library.js <category> <library_name> [major|minor|patch]
  ```
- ✅ Task is registered in `task-catalog.yaml` with status **VALIDATED**; use `register-task.js` to register it or set the status

### Step-by-Step Process

**Use the deploy script only** — do not manually copy `Test/` → `Production/`, edit production `STATUS`, or patch `task-catalog.yaml` by hand.

1. **Deploy from core-knowledge root:**
   ```bash
   node scripts/deploy-task.js <task_id>
   ```
   Example:
   ```bash
   node scripts/deploy-task.js my-task
   ```

   The script:
   - Stops if the task's catalog status is not `VALIDATED`
   - Copies `Test/{task_id}/` → `Production/{task_id}/` (automations library root)
   - Sets `STATUS: ACTIVE` in `Production/{task_id}/task-definition.md`
   - Updates `task-registry/task-catalog.yaml` (`status: ACTIVE`, `environment: production`, `version` from the deployed definition, `last_updated`)
   - Writes the task's `production` record in the catalog: the version that is live, its location, and `deployed_at`

   If shared libraries are still dev folders (no `_v*.*.*` suffix), deploy aborts with a list — publish them, update the manifest to reference versioned folders, then re-run deploy.

2. **Verify deployment:**
   - Confirm `Production/{task_id}/` exists in the automations library
   - Verify `Production/{task_id}/task-definition.md` has `STATUS: ACTIVE`
   - Confirm `task-registry/task-catalog.yaml` entry is `ACTIVE` / `environment: production`, and that `production.version` is the deployed version
   - Test production environment connection (if possible)

### Result

The task's status in the **Task Registry** is updated to **ACTIVE**, signaling it is a stable, production-ready asset available for live operational use.

### Post-Deployment

- Automation is now live in production
- Monitor execution logs (see "Run" workflow below)
- Use `templates/incident-report-template.md` if failures occur
- Use `templates/agent-handoff-template.md` for multi-session work

### Reference

- **Deployment Details:** See [3-phase-process.md](./3-phase-process.md) - Post-Validation: Deployment section
- **Deploy script:** `scripts/deploy-task.js` — see `scripts/README.md`
- **Brain write policy:** [brain-write-policy.md](./brain-write-policy.md)
- **Task Catalog:** `task-registry/task-catalog.yaml` (read-only for agents; writes via `register-task.js` / `deploy-task.js` / `cancel-update.js`)

---

## 5. Run an Automated Task (The Execution)

**Purpose:** Execute a deployed automation task and log results, delivering business value with a full audit trail.

### Prerequisites

- ✅ Task is deployed to production (`production.status` is `ACTIVE` in the catalog)
- ✅ Task is registered in `task-registry/task-catalog.yaml`
- ✅ All environment variables configured, or the config file when running locally (see `storage-registry/env-reference-production.md`)

### Step-by-Step Process

1. **Identify the Task:**
   - Check `task-registry/task-catalog.yaml` to find the task
   - Verify that `production.status` is `ACTIVE`. The task's own `status` can be different, such as `DRAFT`, while an update is in progress; the live version can still be run
   - Read `manifest.yaml` and `task-definition.md` from the folder in `production.location`

2. **Prepare Execution:**
   - Verify environment variables are set (from `env-reference-production.md`), or the config file when running locally
   - Check storage connections are accessible
   - Review task's trigger type:
     - **EVENT:** Wait for event trigger
     - **SCHEDULE:** Set up scheduler (cron, etc.)
     - **MANUAL:** Execute on demand

3. **Execute the Automation:**
   - Trigger `run.js` according to its trigger type (EVENT, SCHEDULE, or MANUAL)
   - `run.js` orchestrates internal modules/subtasks located under `scripts/`
   - Monitor execution for errors

4. **Log the Run:**
   - Write log entry to the automation log file (path/format from the `file_log` entity in `storage-registry/data-dictionary.yaml`; human view: `data-dictionary.md`)
   - **At start:** Status = `running`
     ```json
     {
       "agent_id": "{agent_identifier}",
       "task_name": "{task_name}",
       "task_id": "{task_id}",
       "status": "running",
       "created_at": "{ISO-8601 timestamp}"
     }
     ```
   - **At completion:** Update status to `success` or `failed`
     ```json
     {
       "agent_id": "{agent_identifier}",
       "task_name": "{task_name}",
       "task_id": "{task_id}",
       "status": "success",  // or "failed"
       "error_message": null,  // or error details if failed
       "created_at": "{ISO-8601 timestamp}",
       "completed_at": "{ISO-8601 timestamp}"
     }
     ```
   - Use only status values from `schemas/allowed-values.md`: `running`, `success`, `failed`

5. **Handle Results:**
   - **If Success:**
     - Verify output matches success criteria from task-definition
     - Document any metrics or KPIs
   - **If Failed:**
     - Create incident report using `templates/incident-report-template.md`
     - Follow failure protocol from automation-doc or manifest
     - Notify stakeholders as defined in failure_protocol

### Logging Requirements

- **Log Location:** File-based (defined by `file_log` entity in `data-dictionary.yaml` / generated `data-dictionary.md`)
- **Log Format:** JSON with required fields: `agent_id`, `task_name`, `status`, `created_at`
- **Status Values:** Must use `schemas/allowed-values.md` values only
- **Log Every Run:** Both successful and failed runs must be logged

### Result

Real-world task completion with a full audit trail, ensuring high-fidelity execution based on the Unified Source of Truth.

### Reference

- **Automation Logging:** See `storage-registry/data-dictionary.yaml` (`file_log` entities)
- **Allowed Status Values:** `schemas/allowed-values.md`
- **Incident Reporting:** `templates/incident-report-template.md`

---

## Workflow Summary

```
Register → Automate → Deploy → Run
              ↓
          Improve (can happen at any time)
```

### Workflow Relationships

- **Register** → Creates the requirement record
- **Automate** → Uses 3-Phase Process to build the automation
- **Improve** → Can happen anytime, re-applies 3-Phase Process
- **Deploy** → Moves validated automation to production
- **Run** → Executes deployed automation and logs results

### Key Principles

- **Sequential Flow:** Register → Automate → Deploy → Run (in order)
- **Improve Anytime:** Improvement can happen at any stage
- **Validation Required:** Deploy only happens after validation passes
- **Audit Trail:** All runs must be logged
- **USoT Compliance:** All workflows must respect Unified Source of Truth
- **Brain registry:** Governed files are updated only via `scripts/` (see [brain-write-policy.md](./brain-write-policy.md))
