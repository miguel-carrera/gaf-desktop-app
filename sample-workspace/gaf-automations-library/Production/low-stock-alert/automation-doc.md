---
APPLICATION_ID: low-stock-alert
VERSION: 1.0.0
RESPONSIBLE: Warehouse
STATUS: Active
---

# 🎯 OBJECTIVE
Warn the warehouse before a product runs out.

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** `stock_files` in `local_files`
- **Transformation Rules:**
  1. READ stock.csv
  2. FIND products below their minimum
  3. WRITE alerts.json
- **Hard Constraints:** Do not place orders automatically
- **Final Goal:** No product runs out without a warning

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | 20 min per day | Under 5 minutes |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** `work/{env}/input/LowStockAlert/`
- **Verification Rule:** Quantity and minimum are numbers

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** Log the run as failed and notify Warehouse.
- **System Failure:** Create an incident report and do the work by hand until it is fixed.

# 📑 AUDIT TRAIL
- **Created Date:** 2026-10-20
- **Last Modified:** 2026-10-20
- **Change Notes:** Initial version
