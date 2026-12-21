# invoice-file-renamer: Invoice File Renamer

## 1. METADATA
- **OWNER**: Finance
- **COMPLEXITY_TIER**: SIMPLE
- **STATUS**: IN_DEVELOPMENT
- **EFFORT_TIME**: 20 min per run
- **VERSION**: 1.0

---

## 2. PURPOSE_AND_OBJECTIVE
- **BUSINESS_GOAL**: Give supplier invoices consistent file names so they are easy to find.
- **SUCCESS_METRIC**: 100% of invoices follow the naming rule

---

## 3. KPI_AND_IMPACT
| Metric          | Baseline (Before)      | Target (After)        |
| :-------------- | :--------------------- | :-------------------- |
| **Process Time** | 20 min per run | Under 5 minutes |

---

## 4. DATA_INTEGRATION (SOURCE_OF_TRUTH)
- **PRIMARY_SOURCE**:
  - **STORAGE_ID**: local_files
  - **ENTITY**: order_files
- **REQUIRED_FIELDS**: [supplier, invoice_number, invoice_date]
- **DATA_INTEGRITY_CHECK**: invoices.csv exists and is not empty

---

## 5. EXECUTION_LOGIC
- **TRIGGER**: MANUAL
- **LOGIC_STEPS**:
  1. READ invoices.csv
  2. BUILD the new file names
  3. WRITE the rename list
- **HARD_CONSTRAINTS**:
  - Do not delete or overwrite an original invoice

---

## 6. OUTPUT_SPECIFICATION
- **DESTINATION_STORAGE_ID**: local_files
- **DESTINATION_ENTITY**: report_files
- **OUTPUT_FORMAT**: JSON
