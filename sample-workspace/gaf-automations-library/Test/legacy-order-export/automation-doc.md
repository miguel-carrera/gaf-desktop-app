---
APPLICATION_ID: legacy-order-export
VERSION: 1.0.0
RESPONSIBLE: Operations
STATUS: Active
---

# 🎯 OBJECTIVE
Export orders for the old accounting system.

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** `order_files` in `local_files`
- **Transformation Rules:**
  1. READ orders
  2. WRITE the export file
- **Hard Constraints:** Do not export unpaid orders
- **Final Goal:** Export delivered every night

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | 15 min per day | Under 5 minutes |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** `work/{env}/input/LegacyOrderExport/`
- **Verification Rule:** Order totals are not empty

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** Log the run as failed and notify Operations.
- **System Failure:** Create an incident report and do the work by hand until it is fixed.

# 📑 AUDIT TRAIL
- **Created Date:** 2026-06-15
- **Last Modified:** 2026-06-15
- **Change Notes:** Initial version
