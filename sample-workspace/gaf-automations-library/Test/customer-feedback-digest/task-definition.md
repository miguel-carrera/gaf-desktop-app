# customer-feedback-digest: Customer Feedback Digest

## 1. METADATA
- **OWNER**: Customer Support
- **COMPLEXITY_TIER**: COMPLEX
- **STATUS**: DRAFT
- **EFFORT_TIME**: 3 hrs/week
- **VERSION**: 1.0

---

## 2. PURPOSE_AND_OBJECTIVE
- **BUSINESS_GOAL**: Group customer comments by theme so recurring problems are noticed sooner.
- **SUCCESS_METRIC**: Themes shared with the product team within 1 day

---

## 3. KPI_AND_IMPACT
| Metric          | Baseline (Before)      | Target (After)        |
| :-------------- | :--------------------- | :-------------------- |
| **Process Time** | 3 hrs/week | Under 5 minutes |

---

## 4. DATA_INTEGRATION (SOURCE_OF_TRUTH)
- **PRIMARY_SOURCE**:
  - **STORAGE_ID**: local_files
  - **ENTITY**: contact_files
- **REQUIRED_FIELDS**: [comment_id, comment, received_at]
- **DATA_INTEGRITY_CHECK**: TODO: agree the oldest comment to include

---

## 5. EXECUTION_LOGIC
- **TRIGGER**: EVENT
- **LOGIC_STEPS**:
  1. READ new comments
  2. GROUP them by theme
  3. WRITE a digest
- **HARD_CONSTRAINTS**:
  - Do not include customer names in the digest

---

## 6. OUTPUT_SPECIFICATION
- **DESTINATION_STORAGE_ID**: local_files
- **DESTINATION_ENTITY**: report_files
- **OUTPUT_FORMAT**: TODO: agree the digest format
