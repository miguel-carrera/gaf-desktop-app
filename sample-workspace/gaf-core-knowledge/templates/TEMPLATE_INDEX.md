# 🗂️ TEMPLATE_INDEX: GAF_GOVERNANCE_PROTOCOL

**TEMPLATE:** This index is part of the core-knowledge template. Use it to route documentation by lifecycle phase; keep it if you add project-specific templates.

## 1. SCOPE_AND_PURPOSE
This index provides the routing logic for the Gitarius Automation Framework (GAF) lifecycle. Agents must reference this index to select the correct documentation format for each phase of an automation's life.

---

## 2. LIFECYCLE_ROUTING_TABLE

| PHASE | SCENARIO | REQUIRED_TEMPLATE |
| :--- | :--- | :--- |
| **INITIATION** | Converting requirements from Google Sheets to GitHub. | `task-definition-template.md` |
| **VALIDATION** | Pre-deployment QA and architectural alignment check. | `validation-checklist-template.md` |
| **COMPLETION** | Final technical documentation of a functional automation. | `automation-doc-template.md` |
| **HANDOVER** | Passing state/payload between different Agent sessions. | `agent-handoff-template.md` |
| **EXCEPTION** | Documenting a failure, timeout, or logic error. | `incident-report-template.md` |

---

## 3. TEMPLATE_DESCRIPTIONS

### 🛠️ [task-definition-template.md](./task-definition-template.md)
- **INTENT**: Requirements Capture.
- **CONTEXT**: Links Business Needs to Technical Entities.
- **MANDATORY_FIELDS**: `OWNER`, `PRIMARY_SOURCE`, `HARD_CONSTRAINTS`.

### ✅ [validation-checklist-template.md](./validation-checklist-template.md)
- **INTENT**: Quality Control.
- **CONTEXT**: Ensures the automation doesn't break "Information Integrity" rules.
- **MANDATORY_FIELDS**: `STORAGE_REGISTRY_COMPLIANCE`, `SECRET_EXPOSURE_CHECK`.

### 📖 [automation-doc-template.md](./automation-doc-template.md)
- **INTENT**: Permanent Technical Record.
- **CONTEXT**: Lives in the automations library (alongside the code) at `Test/{task_id}/` or `Production/{task_id}/`.
- **MANDATORY_FIELDS**: `LOGIC_FLOW`, `STORAGE_DEPENDENCIES`.

### 🤝 [agent-handoff-template.md](./agent-handoff-template.md)
- **INTENT**: Workflow Continuity.
- **CONTEXT**: Used for multi-step processing (e.g., a batch job passing partial results to a follow-up agent).
- **MANDATORY_FIELDS**: `DATA_LOCATION`, `PENDING_ACTIONS`.

### 🚨 [incident-report-template.md](./incident-report-template.md)
- **INTENT**: Exception Documentation.
- **CONTEXT**: Used when a failure, timeout, or logic error occurs.
- **MANDATORY_FIELDS**: `INCIDENT_SUMMARY`, `LAST_SUCCESSFUL_ENTITY`.