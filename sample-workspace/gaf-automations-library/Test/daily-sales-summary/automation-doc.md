---
APPLICATION_ID: daily-sales-summary
VERSION: 1.0.0
RESPONSIBLE: Sales
STATUS: Active
---

# 🎯 OBJECTIVE
Give the sales team yesterday's totals without manual spreadsheet work.

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** `sales_files` in `local_files`
- **Transformation Rules:**
  1. READ sales.csv
  2. VALIDATE each row
  3. TOTAL sales by product
  4. WRITE summary.json
- **Hard Constraints:** Do not change the sales file
- **Final Goal:** Summary ready by 07:00 every day

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | 30 min per day | Under 5 minutes |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** `work/{env}/input/DailySalesSummary/`
- **Verification Rule:** Quantity and price are numbers

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** Log the run as failed and notify Sales.
- **System Failure:** Create an incident report and do the work by hand until it is fixed.

# 📑 AUDIT TRAIL
- **Created Date:** 2026-10-05
- **Last Modified:** 2026-10-05
- **Change Notes:** Initial version
