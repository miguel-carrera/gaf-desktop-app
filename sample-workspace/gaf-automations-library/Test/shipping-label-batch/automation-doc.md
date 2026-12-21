---
APPLICATION_ID: shipping-label-batch
VERSION: 1.0.0
RESPONSIBLE: Warehouse
STATUS: Draft
---

# 🎯 OBJECTIVE
Prepare all shipping labels for the day in one step.

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** `order_files` in `local_files`
- **Transformation Rules:**
  1. READ open orders
  2. VALIDATE addresses
  3. WRITE one label file
- **Hard Constraints:** Do not create a label for a cancelled order
- **Final Goal:** Label preparation takes under 5 minutes per day

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | 45 min per day | Under 5 minutes |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** `work/{env}/input/ShippingLabelBatch/`
- **Verification Rule:** Every order has an address

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** Log the run as failed and notify Warehouse.
- **System Failure:** Create an incident report and do the work by hand until it is fixed.

# 📑 AUDIT TRAIL
- **Created Date:** 2026-12-14
- **Last Modified:** 2026-12-14
- **Change Notes:** Initial version
