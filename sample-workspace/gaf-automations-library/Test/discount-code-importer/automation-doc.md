---
APPLICATION_ID: discount-code-importer
VERSION: 1.0.0
RESPONSIBLE: Marketing
STATUS: Draft
---

# 🎯 OBJECTIVE
Load new discount codes from a spreadsheet.

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** `order_files` in `local_files`
- **Transformation Rules:**
  1. READ the codes
  2. VALIDATE each code
  3. WRITE the import file
- **Hard Constraints:** Do not overwrite an existing code
- **Final Goal:** Codes available within 10 minutes

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | 30 min per run | Under 5 minutes |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** `work/{env}/input/DiscountCodeImporter/`
- **Verification Rule:** Percent is between 1 and 100

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** Log the run as failed and notify Marketing.
- **System Failure:** Create an incident report and do the work by hand until it is fixed.

# 📑 AUDIT TRAIL
- **Created Date:** 2026-12-16
- **Last Modified:** 2026-12-16
- **Change Notes:** Initial version
