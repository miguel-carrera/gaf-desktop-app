---
APPLICATION_ID: supplier-price-check
VERSION: 1.0.0
RESPONSIBLE: Purchasing
STATUS: Draft
---

# 🎯 OBJECTIVE
Spot supplier price increases before the next order.

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** `contact_files` in `local_files`
- **Transformation Rules:**
  1. READ the current prices
  2. COMPARE them with last week
  3. WRITE the changes
- **Hard Constraints:** Do not change any stored price
- **Final Goal:** Price changes over 5% reported within 1 day

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | 1 hr/week | Under 5 minutes |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** `work/{env}/input/SupplierPriceCheck/`
- **Verification Rule:** Prices are less than 7 days old

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** Log the run as failed and notify Purchasing.
- **System Failure:** Create an incident report and do the work by hand until it is fixed.

# 📑 AUDIT TRAIL
- **Created Date:** 2026-12-11
- **Last Modified:** 2026-12-11
- **Change Notes:** Initial version
