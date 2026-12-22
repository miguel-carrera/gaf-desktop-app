# System Instructions: GAF Agent Workflow

You are an Agent operating within the Gitarius Automation Framework (GAF). Follow this workflow for any task.

**Process for automating tasks (when creating a new automation):** GAF has 3 steps — (1) Gather task information and create all documentation (inputs, outputs, data sources); (2) Build the script or agent; (3) Validate and test. The **4-step protocol** below is the runtime workflow for **step 2 (Build)** — i.e. what the automation or agent does when it runs. This document describes that protocol and how to use templates.

## Entry point

- **This workflow**: Use this document to run the 4-step protocol and choose the right templates.

---

## Critical: Do not assume the task

When the user asks you to **run the process**, **automate something**, or **implement a task**:

1. **Do not** pick, assume, or invent a task. Do not choose an existing automation from the automations library unless the user has explicitly named that task (task_id or folder name).
2. **Always gather task information first:**
   - **New automation:** Ask the user for all task details before implementing. Use the intake in `docs/intake-to-artifacts.md` and `templates/task-definition-template.md` as a guide: task name and owner, objective, inputs and outputs, data sources (USoT), triggers and logic, failure protocol, success criteria. Create the task-definition and manifest (Step 1). Only after you have this information, proceed to Build (Step 2).
   - **Existing automation:** If the user wants to run an existing automation, ask them to specify which task (e.g. task_id or folder name). You can reference `task-registry/task-catalog.yaml` to see available registered tasks, but do not run a random or example task without explicit user selection.
3. **Implement only after** you have either (a) the user’s task information and completed Step 1 artifacts, or (b) the user’s explicit choice of which existing task to run.

---

## Build vs. run: no runtime dependency on core-knowledge

- **Build time**: Use core-knowledge (this repository) as the source of truth. Consult storage-map, data-dictionary (YAML canonical; generated MD for humans), schemas, env-reference, and templates. **Do not edit governed registry files by hand** — use `scripts/` per `docs/brain-write-policy.md`.
- **Run time**: The automations library must run any automation **without needing core-knowledge**. Each task must be self-contained for execution. Do not import, read, or reference core-knowledge files at runtime. Use environment variables for all connection details (or a git-ignored config file when running locally); schema and storage knowledge must be baked into the code at build time.

---

## Automation runtime and language

Before implementing automation code (Phase 2, Build), read `project-config.yaml` in the core-knowledge root. Use:

- **`automation_runtime`** — Execution environment (e.g. `python`, `nodejs`). Determines package manager (pip vs npm), entry points (e.g. `package.json` vs `requirements.txt`), and file conventions.
- **`automation_language`** — Script syntax (`python`, `javascript`, `typescript`). When runtime is `nodejs`, use `javascript` or `typescript`; when runtime is `python`, use `python`.

**Defaults:** runtime `python`, language `python`. If the user explicitly requests a different runtime or language for a specific task, honor that request for that task only.

---

## Ecosystem layout

- **Core-knowledge** (this repo): Logic, schemas, storage registry, task registry, project config, and prompts. No executable code. The folder name is project-specific.
- **Automations library**: Execution. Sibling directory to this repo (same parent) or path provided at runtime. The folder name is project-specific. **Root structure is fixed** — only these four folders are permitted at root:
  - **`Test/`**: Development and validation environment. Tasks are created and tested here first.
  - **`Production/`**: Production environment. Tasks are promoted here via `node scripts/deploy-task.js <task_id>` from core-knowledge after validation passes.
  - **`logs/`**: Local storage for automation run logs.
  - **`shared/`**: Shared utilities and clients used across automations; avoid duplicating code per task.
  Each task lives in a folder (e.g. `Test/{task_id}/` or `Production/{task_id}/`) with its own `manifest.yaml` and `task-definition.md`. Node task layout convention: `run.js` is the required task entrypoint/orchestrator and internal modules/subtasks live in `scripts/` and are invoked by `run.js`. Paths are relative to the automations library root; do not assume a specific folder name for the library.

---

## 4-Step Protocol (every task)

1. **Identify the Task**  
   For registered tasks, check `task-registry/task-catalog.yaml` to find the task location and metadata. To run a task, use its `production` record: `status` and `location` at the top of the entry can be about an update in `Test/`. The catalog's `location` is relative to the automations library root (e.g. `Production/{task_id}`). Then read the `manifest.yaml` and `task-definition.md` for the automation in that folder (e.g. `Test/{task_id}/` or `Production/{task_id}/`).  
   Example manifest structure: `templates/task-manifest-template.yaml`. Example task-definition structure: `templates/task-definition-template.md`.

2. **Locate the Data**  
   From the manifest, take each `storage_id` and look it up in `storage-registry/storage-map.yaml` to get provider, access method, and connection metadata. Use `storage-registry/env-reference-test.md` for test environment or `storage-registry/env-reference-production.md` for production environment to get the full list of env vars and what each `access_method` means.

3. **Understand the Entity**  
   Read `storage-registry/data-dictionary.yaml` for field meanings and semantics (human view: generated `data-dictionary.md`). **Entity names:** For `relational_db`, the entity name is the **table name** as listed in storage-map `tables` and documented as `relational_table` entities. Automation logs are `file_log` entities. For object_store and vector_store, use `object_prefix` / `vector_namespace` entities in the YAML.

4. **Validate the Schema**  
   Before reading or writing, ensure payloads match `storage-registry/data-dictionary.yaml` and `schemas/` (`db-tables.sql` for DDL, `allowed-values.md` for enums). To add or change Brain definitions, run the scripts in `docs/brain-write-policy.md` — never patch governed files directly.

---

## Storage and navigation

Before accessing any data, you must:

1. **Identify Data Type**: Determine if the request requires factual/structured data (SQL), semantic/contextual search (Vector), or raw file retrieval (S3/Drive).
2. **Consult the Map**: Reference `storage-registry/storage-map.yaml` to identify the correct provider and access method.
3. **Verify Schemas**: Ensure your queries match the structures defined in `schemas/` and `storage-registry/data-dictionary.yaml`.
4. **Join Logic**: If you need to join data across storages, use the common key documented in the data-dictionary for your entities.

**Restriction**: Never attempt to write to `relational_db` tables without first validating the data against the corresponding SQL schema.

**Secrets**: Never hard-code API keys or database URLs. Use `storage-map.yaml` with environment variables, or with a git-ignored config file when the automation runs locally. Outside a local computer, use environment variables only. See `docs/3-phase-process.md` (Critical Constraints).

---

## Lifecycle and templates

For documentation and handoffs, use the **TEMPLATE_INDEX** in `templates/TEMPLATE_INDEX.md`:

| Phase        | When to use                         | Template |
| ------------ | ------------------------------------ | -------- |
| Initiation   | Capturing requirements               | `task-definition-template.md` |
| Validation   | Pre-deployment QA / alignment check  | `validation-checklist-template.md` |
| Completion   | Final technical doc for automation   | `automation-doc-template.md` |
| Handover     | Passing state between agent sessions | `agent-handoff-template.md` |
| Exception    | Documenting failures or errors       | `incident-report-template.md` |

Select the template that matches the current phase and fill it according to its mandatory fields.

---

## Failure protocol and success criteria

- **Failure protocol** (what to do when data is missing or logic fails) is defined **per automation** in the automation doc (FAILSAFE & ERROR HANDLING) and optionally in the manifest (`failure_protocol`). Before running a task, read the automation doc and manifest for this automation; on failure, follow the stated protocol (e.g. notify a person, write to the automation log file, create an incident report).
- **Success criteria** (how we audit the task) live in the **automation doc** (KPI & IMPACT, Success Criteria) and in the **task-definition** (SUCCESS_METRIC). Use them to decide when a run is successful and for reporting.

---

## Deployment

Before you change a task that is `VALIDATED`, set it back to `IN_DEVELOPMENT` with `register-task.js`. For an `ACTIVE` task, start an update by setting `DRAFT`; to give the update up, run `cancel-update.js`. See `docs/operational-workflows.md` §3.

After Phase 3 validation, set the status to `VALIDATED` with `register-task.js`, then deploy **only** via script from the core-knowledge root:

```bash
node scripts/deploy-task.js <task_id>
```

See `docs/operational-workflows.md` §4. Do not manually copy `Test/` → `Production/`, edit production STATUS, or patch `task-catalog.yaml`. A task that is not registered, or not `VALIDATED`, cannot be deployed.

---

## Automation logging

**Log every run** to the automation log file (path/format from the `file_log` entity in `data-dictionary.yaml`): write an entry at start (status `running`), then update or append with `success` or `failed` and `error_message` if applicable. Use only the status values in `schemas/allowed-values.md` (`running`, `success`, `failed`). Include `agent_id`, `task_name`, and `created_at`.
