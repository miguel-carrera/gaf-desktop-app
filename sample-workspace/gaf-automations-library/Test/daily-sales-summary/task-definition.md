# daily-sales-summary: Daily Sales Summary

## 1. METADATA
- **OWNER**: Sales
- **COMPLEXITY_TIER**: MID_COMPLEX
- **STATUS**: IN_DEVELOPMENT
- **EFFORT_TIME**: 30 min per day
- **VERSION**: 1.0

---

## 2. PURPOSE_AND_OBJECTIVE
- **BUSINESS_GOAL**: Give the sales team yesterday's totals without manual spreadsheet work.
- **SUCCESS_METRIC**: Summary ready by 07:00 every day

---

## 3. KPI_AND_IMPACT
| Metric          | Baseline (Before)      | Target (After)        |
| :-------------- | :--------------------- | :-------------------- |
| **Process Time** | 30 min per day | Under 5 minutes |

---

## 4. DATA_INTEGRATION (SOURCE_OF_TRUTH)
- **PRIMARY_SOURCE**:
  - **STORAGE_ID**: local_files
  - **ENTITY**: sales_files
- **REQUIRED_FIELDS**: [product, quantity, unit_price]
- **DATA_INTEGRITY_CHECK**: Quantity and price are numbers

---

## 5. EXECUTION_LOGIC
- **TRIGGER**: SCHEDULE
- **LOGIC_STEPS**:
  1. READ sales.csv
  2. VALIDATE each row
  3. TOTAL sales by product
  4. WRITE summary.json
- **HARD_CONSTRAINTS**:
  - Do not change the sales file

---

## 6. OUTPUT_SPECIFICATION
- **DESTINATION_STORAGE_ID**: local_files
- **DESTINATION_ENTITY**: report_files
- **OUTPUT_FORMAT**: JSON
