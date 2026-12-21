---
APPLICATION_ID: invoice-file-renamer
VERSION: 1.0.0
RESPONSIBLE: Finance
STATUS: Testing
---

# 🎯 OBJECTIVE
Give supplier invoices consistent file names so they are easy to find.

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** `order_files` in `local_files`
- **Transformation Rules:**
  1. READ invoices.csv
  2. BUILD the new file names
  3. WRITE the rename list
- **Hard Constraints:** Do not delete or overwrite an original invoice
- **Final Goal:** 100% of invoices follow the naming rule

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | 20 min per run | Under 5 minutes |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** `work/{env}/input/InvoiceFileRenamer/`
- **Verification Rule:** invoices.csv exists and is not empty

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** Log the run as failed and notify Finance.
- **System Failure:** Create an incident report and do the work by hand until it is fixed.

# 📑 AUDIT TRAIL
- **Created Date:** 2026-12-08
- **Last Modified:** 2026-12-08
- **Change Notes:** Initial version
