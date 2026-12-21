# legacy-order-export: Legacy Order Export

## 1. METADATA
- **OWNER**: Operations
- **COMPLEXITY_TIER**: SIMPLE
- **STATUS**: IN_DEVELOPMENT
- **EFFORT_TIME**: 15 min per day
- **VERSION**: 1.0

---

## 2. PURPOSE_AND_OBJECTIVE
- **BUSINESS_GOAL**: Export orders for the old accounting system.
- **SUCCESS_METRIC**: Export delivered every night

---

## 3. KPI_AND_IMPACT
| Metric          | Baseline (Before)      | Target (After)        |
| :-------------- | :--------------------- | :-------------------- |
| **Process Time** | 15 min per day | Under 5 minutes |

---

## 4. DATA_INTEGRATION (SOURCE_OF_TRUTH)
- **PRIMARY_SOURCE**:
  - **STORAGE_ID**: local_files
  - **ENTITY**: order_files
- **REQUIRED_FIELDS**: [order_id, total]
- **DATA_INTEGRITY_CHECK**: Order totals are not empty

---

## 5. EXECUTION_LOGIC
- **TRIGGER**: SCHEDULE
- **LOGIC_STEPS**:
  1. READ orders
  2. WRITE the export file
- **HARD_CONSTRAINTS**:
  - Do not export unpaid orders

---

## 6. OUTPUT_SPECIFICATION
- **DESTINATION_STORAGE_ID**: local_files
- **DESTINATION_ENTITY**: report_files
- **OUTPUT_FORMAT**: JSON
