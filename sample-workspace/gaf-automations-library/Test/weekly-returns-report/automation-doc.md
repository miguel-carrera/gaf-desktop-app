---
APPLICATION_ID: weekly-returns-report
VERSION: 1.0.0
RESPONSIBLE: Operations
STATUS: Testing
---

# 🎯 OBJECTIVE
Show which products are returned most, and why.

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** `order_files` in `local_files`
- **Transformation Rules:**
  1. READ returns.csv
  2. GROUP returns by product and reason
  3. WRITE the report
- **Hard Constraints:** Do not include customer details
- **Final Goal:** Report ready by 09:00 every Monday

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | 2 hrs/week | Under 5 minutes |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** `work/{env}/input/WeeklyReturnsReport/`
- **Verification Rule:** At least one return in the file

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** Log the run as failed and notify Operations.
- **System Failure:** Create an incident report and do the work by hand until it is fixed.

# 📑 AUDIT TRAIL
- **Created Date:** 2026-11-24
- **Last Modified:** 2026-11-24
- **Change Notes:** Initial version
