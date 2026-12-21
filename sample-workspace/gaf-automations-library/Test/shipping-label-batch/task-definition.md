# shipping-label-batch: Shipping Label Batch

## 1. METADATA
- **OWNER**: Warehouse
- **COMPLEXITY_TIER**: SIMPLE
- **STATUS**: APPROVED
- **EFFORT_TIME**: 45 min per day
- **VERSION**: 1.0

---

## 2. PURPOSE_AND_OBJECTIVE
- **BUSINESS_GOAL**: Prepare all shipping labels for the day in one step.
- **SUCCESS_METRIC**: Label preparation takes under 5 minutes per day

---

## 3. KPI_AND_IMPACT
| Metric          | Baseline (Before)      | Target (After)        |
| :-------------- | :--------------------- | :-------------------- |
| **Process Time** | 45 min per day | Under 5 minutes |

---

## 4. DATA_INTEGRATION (SOURCE_OF_TRUTH)
- **PRIMARY_SOURCE**:
  - **STORAGE_ID**: local_files
  - **ENTITY**: order_files
- **REQUIRED_FIELDS**: [order_id, address, service]
- **DATA_INTEGRITY_CHECK**: Every order has an address

---

## 5. EXECUTION_LOGIC
- **TRIGGER**: MANUAL
- **LOGIC_STEPS**:
  1. READ open orders
  2. VALIDATE addresses
  3. WRITE one label file
- **HARD_CONSTRAINTS**:
  - Do not create a label for a cancelled order

---

## 6. OUTPUT_SPECIFICATION
- **DESTINATION_STORAGE_ID**: local_files
- **DESTINATION_ENTITY**: report_files
- **OUTPUT_FORMAT**: JSON
