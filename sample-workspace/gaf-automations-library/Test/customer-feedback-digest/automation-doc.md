---
APPLICATION_ID: customer-feedback-digest
VERSION: 1.0.0
RESPONSIBLE: Customer Support
STATUS: Draft
---

# 🎯 OBJECTIVE
Group customer comments by theme so recurring problems are noticed sooner.

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** `contact_files` in `local_files`
- **Transformation Rules:**
  1. READ new comments
  2. GROUP them by theme
  3. WRITE a digest
- **Hard Constraints:** Do not include customer names in the digest
- **Final Goal:** Themes shared with the product team within 1 day

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | 3 hrs/week | Under 5 minutes |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** `work/{env}/input/CustomerFeedbackDigest/`
- **Verification Rule:** TODO: agree the oldest comment to include

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** Log the run as failed and notify Customer Support.
- **System Failure:** Create an incident report and do the work by hand until it is fixed.

# 📑 AUDIT TRAIL
- **Created Date:** 2026-12-18
- **Last Modified:** 2026-12-18
- **Change Notes:** Initial version
