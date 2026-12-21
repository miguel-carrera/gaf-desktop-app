# weekly-returns-report: Weekly Returns Report

## 1. METADATA
- **OWNER**: Operations
- **COMPLEXITY_TIER**: MID_COMPLEX
- **STATUS**: VALIDATED
- **EFFORT_TIME**: 2 hrs/week
- **VERSION**: 1.0

---

## 2. PURPOSE_AND_OBJECTIVE
- **BUSINESS_GOAL**: Show which products are returned most, and why.
- **SUCCESS_METRIC**: Report ready by 09:00 every Monday

---

## 3. KPI_AND_IMPACT
| Metric          | Baseline (Before)      | Target (After)        |
| :-------------- | :--------------------- | :-------------------- |
| **Process Time** | 2 hrs/week | Under 5 minutes |

---

## 4. DATA_INTEGRATION (SOURCE_OF_TRUTH)
- **PRIMARY_SOURCE**:
  - **STORAGE_ID**: local_files
  - **ENTITY**: order_files
- **REQUIRED_FIELDS**: [product, reason, returned_at]
- **DATA_INTEGRITY_CHECK**: At least one return in the file

---

## 5. EXECUTION_LOGIC
- **TRIGGER**: SCHEDULE
- **LOGIC_STEPS**:
  1. READ returns.csv
  2. GROUP returns by product and reason
  3. WRITE the report
- **HARD_CONSTRAINTS**:
  - Do not include customer details

---

## 6. OUTPUT_SPECIFICATION
- **DESTINATION_STORAGE_ID**: local_files
- **DESTINATION_ENTITY**: report_files
- **OUTPUT_FORMAT**: JSON
