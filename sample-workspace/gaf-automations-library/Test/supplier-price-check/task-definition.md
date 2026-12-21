# supplier-price-check: Supplier Price Check

## 1. METADATA
- **OWNER**: Purchasing
- **COMPLEXITY_TIER**: MID_COMPLEX
- **STATUS**: DRAFT
- **EFFORT_TIME**: 1 hr/week
- **VERSION**: 1.0

---

## 2. PURPOSE_AND_OBJECTIVE
- **BUSINESS_GOAL**: Spot supplier price increases before the next order.
- **SUCCESS_METRIC**: Price changes over 5% reported within 1 day

---

## 3. KPI_AND_IMPACT
| Metric          | Baseline (Before)      | Target (After)        |
| :-------------- | :--------------------- | :-------------------- |
| **Process Time** | 1 hr/week | Under 5 minutes |

---

## 4. DATA_INTEGRATION (SOURCE_OF_TRUTH)
- **PRIMARY_SOURCE**:
  - **STORAGE_ID**: local_files
  - **ENTITY**: contact_files
- **REQUIRED_FIELDS**: [supplier, sku, price]
- **DATA_INTEGRITY_CHECK**: Prices are less than 7 days old

---

## 5. EXECUTION_LOGIC
- **TRIGGER**: SCHEDULE
- **LOGIC_STEPS**:
  1. READ the current prices
  2. COMPARE them with last week
  3. WRITE the changes
- **HARD_CONSTRAINTS**:
  - Do not change any stored price

---

## 6. OUTPUT_SPECIFICATION
- **DESTINATION_STORAGE_ID**: local_files
- **DESTINATION_ENTITY**: report_files
- **OUTPUT_FORMAT**: JSON
