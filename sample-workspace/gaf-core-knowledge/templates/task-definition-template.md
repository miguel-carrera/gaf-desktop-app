# [TASK_ID]: [TASK_NAME]

**TEMPLATE:** Copy this template into `Test/{task_id}/task-definition.md` (for test) or `Production/{task_id}/task-definition.md` (for production), relative to the automations library root and fill for each new task. Map STORAGE_ID and ENTITY to your project’s `storage-map.yaml` and `data-dictionary.yaml` (see generated `data-dictionary.md`).

## 1. METADATA
- **OWNER**: [Name/Department]
- **COMPLEXITY_TIER**: [SIMPLE | MID_COMPLEX | COMPLEX]
- **STATUS**: [DRAFT | APPROVED | IN_DEVELOPMENT | VALIDATED | ACTIVE | DEPRECATED]
- **EFFORT_TIME**: [Estimated human time the task currently consumes, e.g., '30 min per run' or '3 hrs/week']
- **VERSION**: 1.0

---

## 2. PURPOSE_AND_OBJECTIVE
- **BUSINESS_GOAL**: [Describe the high-level 'Why']
- **SUCCESS_METRIC**: [Measurable outcome, e.g., 'Reduce latency by 20%']

---

## 3. KPI_AND_IMPACT
| Metric          | Baseline (Before)      | Target (After)        |
| :-------------- | :--------------------- | :-------------------- |
| **Process Time** | [e.g., 2 hours/day]    | [e.g., 5 mins/day]    |
| **Accuracy/Cost** | [Current state]        | [Expected state]      |

---

## 4. DATA_INTEGRATION (SOURCE_OF_TRUTH)
> **Instruction for Agent**: Map these to `storage-map.yaml` and `data-dictionary.yaml`. Add missing Brain definitions via `scripts/register-storage-node.js` and `scripts/register-entity.js` (see `docs/brain-write-policy.md`).

- **PRIMARY_SOURCE**: 
  - **STORAGE_ID**: [e.g., relational_db]
  - **ENTITY**: [e.g., my_table]
- **REQUIRED_FIELDS**: [[field_1], [field_2], [field_3]]
- **DATA_INTEGRITY_CHECK**: [Criteria for data validity, e.g., 'Timestamp < 24h']

---

## 5. EXECUTION_LOGIC
- **TRIGGER**: [EVENT | SCHEDULE | MANUAL]
- **LOGIC_STEPS**:
  1. [Action 1: e.g., FETCH data from PRIMARY_SOURCE]
  2. [Action 2: e.g., VALIDATE schema against core-knowledge]
  3. [Action 3: e.g., TRANSFORM data using GPT-4o]
- **HARD_CONSTRAINTS**:
  - [CONSTRAINT_1: e.g., 'Do not modify historical records']
  - [CONSTRAINT_2: e.g., 'Max token usage per run: 5000']

---

## 6. OUTPUT_SPECIFICATION
- **DESTINATION_STORAGE_ID**: [e.g., object_store]
- **DESTINATION_ENTITY**: [e.g., reports_bucket]
- **OUTPUT_FORMAT**: 
  ```json
  {
    "task_id": "string",
    "result": "string",
    "timestamp": "ISO-8601"
  }