# discount-code-importer: Discount Code Importer

## 1. METADATA
- **OWNER**: Marketing
- **COMPLEXITY_TIER**: SIMPLE
- **STATUS**: DRAFT
- **EFFORT_TIME**: 30 min per run
- **VERSION**: 1.0

---

## 2. PURPOSE_AND_OBJECTIVE
- **BUSINESS_GOAL**: Load new discount codes from a spreadsheet.
- **SUCCESS_METRIC**: Codes available within 10 minutes

---

## 3. KPI_AND_IMPACT
| Metric          | Baseline (Before)      | Target (After)        |
| :-------------- | :--------------------- | :-------------------- |
| **Process Time** | 30 min per run | Under 5 minutes |

---

## 4. DATA_INTEGRATION (SOURCE_OF_TRUTH)
- **PRIMARY_SOURCE**:
  - **STORAGE_ID**: local_files
  - **ENTITY**: order_files
- **REQUIRED_FIELDS**: [code, percent]
- **DATA_INTEGRITY_CHECK**: Percent is between 1 and 100

---

## 5. EXECUTION_LOGIC
- **TRIGGER**: MANUAL
- **LOGIC_STEPS**:
  1. READ the codes
  2. VALIDATE each code
  3. WRITE the import file
- **HARD_CONSTRAINTS**:
  - Do not overwrite an existing code

---

## 6. OUTPUT_SPECIFICATION
- **DESTINATION_STORAGE_ID**: local_files
- **DESTINATION_ENTITY**: report_files
- **OUTPUT_FORMAT**: JSON
