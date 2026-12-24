# Requirement Intake → GAF Artifacts

**TEMPLATE:** This document maps the **Automation Requirements** intake (e.g. the 7-section "Task Owner Input" from GAF - Automation Requirements) to the artifacts in core-knowledge and the automations library. Use it when turning a new requirement into the correct templates and manifest. All paths are relative to their respective roots (core-knowledge root; automations library root). Customize section names or artifact paths if your project's intake differs.

> **📋 For the complete automation lifecycle:** See [3-phase-process.md](./3-phase-process.md) for comprehensive coverage of all three phases (Intake & Documentation, Implementation, Validation & Testing).

## Phase 1: Intake & Documentation (The Blueprint)

**Goal:** Capture 100% of the task requirements and data dependencies before a single line of code is written.

### The Golden Rule

**Do not move to the Build phase until the task is confirmed by the user and the documentation is complete. No assumptions are allowed.**

---

## Mapping table

| Intake section | Field / question | GAF artifact | Location |
|----------------|------------------|--------------|----------|
| **1. Identification** | Task Name, Task Owner, Complexity Tier | Task definition | `templates/task-definition-template.md` → `Test/{task_id}/task-definition.md` (sections 1 METADATA, 2 PURPOSE) |
| | | Manifest | `templates/task-manifest-template.yaml` → `Test/{task_id}/manifest.yaml` (task_id, name, version) |
| **2. Purpose** | Objective of the task, business goal | Task definition | Section 2 (PURPOSE_AND_OBJECTIVE), SUCCESS_METRIC |
| | | Automation doc | OBJECTIVE, KPI & IMPACT |
| **3. Source of Truth** | Required data points, USoT location, verification rules | Task definition | Section 3 (DATA_INTEGRATION): STORAGE_ID, ENTITY, REQUIRED_FIELDS, DATA_INTEGRITY_CHECK |
| | | Manifest | storage_dependencies (storage_id, entities, access); optional `local_files` if the task's files on this computer aren't in the workspace's folders |
| | | Data dictionary + storage-map | Ensure entities exist (via `register-storage-node.js`, `register-entity.js`; see [brain-write-policy.md](./brain-write-policy.md)) |
| | | Task registry | Register task via `register-task.js` when onboarding (status `DRAFT` / `APPROVED`) |
| **4. Logic & trigger** | Trigger, step-by-step logic, hard constraints | Task definition | Section 4 (EXECUTION_LOGIC): TRIGGER, LOGIC_STEPS, HARD_CONSTRAINTS |
| | | Manifest | Optional `parameters`: what the user enters for each run, such as a month |
| | | Automation doc | BUSINESS LOGIC (AI GUIDELINES), Transformation Rules, Hard Constraints |
| **5. Output** | Destination, output format | Task definition | Section 5 (OUTPUT_SPECIFICATION): DESTINATION_STORAGE_ID, DESTINATION_ENTITY, OUTPUT_FORMAT |
| | | Automation doc | Final Goal, output examples |
| **6. Error handling** | Failure protocol (what to do if data missing or logic fails) | Automation doc | FAILSAFE & ERROR HANDLING |
| | | Manifest | Optional `failure_protocol` (who to notify, fallback) |
| | | Incident template | When documenting a failure: `templates/incident-report-template.md` |
| **7. Benchmarks** | Success criteria, how we audit | Task definition | SUCCESS_METRIC (section 2) |
| | | Automation doc | KPI & IMPACT, Success Criteria |

---

## Phase 1 Flow: Creating the Blueprint

Follow these steps to complete Phase 1 (Intake & Documentation):

1. **Capture intake** — Gather all 7 sections from the requirement intake:
   - Identification (Task Name, Owner, Complexity Tier)
   - Purpose (Objective, Business Goal)
   - Source of Truth (Required data points, USoT location, verification rules)
   - Logic & Trigger (Trigger type, step-by-step logic, hard constraints)
   - Output (Destination, output format)
   - Error Handling (Failure protocol)
   - Benchmarks (Success criteria)

2. **Create task folder** — Create folder in **Test environment**: `Test/{task_id}/` (relative to automations library root)

3. **Create task-definition** — At `Test/{task_id}/task-definition.md`:
   - Use `templates/task-definition-template.md` as the template
   - Fill sections 1–5 from intake data
   - **Critical:** Set STORAGE_ID and ENTITY to match `storage-map.yaml` (for relational_db, entity name = table name)
   - Set STATUS to `DRAFT` (or `APPROVED` after sign-off; not ACTIVE until production deployment)

4. **Create manifest** — At `Test/{task_id}/manifest.yaml`:
   - Use `templates/task-manifest-template.yaml` as the template
   - Include: task_id, name, version
   - **Critical:** Declare all `storage_dependencies` (storage_id, entities, access) from USoT location
   - Include optional `failure_protocol` if specified
   - Include optional `parameters` if the user must or can enter something for each run
   - Include optional `local_files` if the task keeps files on this computer in other folders than the workspace's (see [operational-workflows.md](./operational-workflows.md) §0)

5. **Map to Storage Registry (scripts)** — Verify and map all data sources:
   - Read `storage-registry/storage-map.yaml` and `data-dictionary.yaml` (generated `data-dictionary.md` for review)
   - If nodes or entities are missing, add them via scripts from core-knowledge root (do not edit governed files by hand):
     ```bash
     node scripts/register-storage-node.js <storage-node-payload.json>
     node scripts/register-entity.js <entity-payload.json>
     node scripts/update-db-schema.js <db-schema-payload.json>
     ```
   - Register the task in the catalog when ready: `node scripts/register-task.js <task-payload.json>`

6. **User confirmation** — Get user confirmation that:
   - All requirements are captured correctly
   - All data sources are properly mapped
   - Documentation is complete and accurate

---

## Phase 1 Completion Checklist

Before proceeding to Phase 2 (Implementation), verify:

- [ ] All 7 intake sections captured
- [ ] Task folder created in `Test/{task_id}/`
- [ ] Task definition created (`task-definition.md`) with all 5 sections complete
- [ ] Manifest created (`manifest.yaml`) with all storage_dependencies declared
- [ ] Local input and output folders are defined, in `project-config.yaml` or in the manifest's `local_files`
- [ ] All STORAGE_ID values match keys in `storage-map.yaml`
- [ ] All ENTITY values exist in `storage-map.yaml` and `data-dictionary.yaml`
- [ ] Task registered in catalog via `register-task.js` when applicable
- [ ] All data sources mapped to storage registry
- [ ] User has confirmed and approved the documentation
- [ ] No assumptions made — all requirements explicitly documented

**Only proceed to Phase 2 when all Phase 1 items are complete.**

---

## Next Steps

After completing Phase 1:

- **Phase 2 (Implementation):** See [prompts/agent-workflow.md](../prompts/agent-workflow.md) for the 4-Step Protocol and implementation details
- **Phase 3 (Validation & Testing):** See [3-phase-process.md](./3-phase-process.md) for validation requirements and use `templates/validation-checklist-template.md` for the checklist
- **Deployment:** After Phase 3 validation passes, see [operational-workflows.md](./operational-workflows.md) §4 (`deploy-task.js`)

---

## Key Principles

- **Documentation first:** No code is written until Phase 1 is 100% complete
- **USoT mapping required:** All data sources must exist in storage-map and data-dictionary (use Brain scripts to add missing definitions)
- **Declarative Access:** Only storage nodes and entities declared in the manifest can be used
- **No assumptions:** Every requirement must be explicitly documented and confirmed
