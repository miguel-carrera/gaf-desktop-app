---
APPLICATION_ID: [unique-task-id]
VERSION: 1.0.0
RESPONSIBLE: [Name]
---

**TEMPLATE:** Copy into your automation folder in `Test/{task_id}/` (for test) or `Production/{task_id}/` (for production), relative to the automations library root, and fill. Keep in sync with the task-definition and manifest. The task's status is not repeated here: it is in `task-definition.md` and `task-catalog.yaml`, and `register-task.js` keeps both in step.

# 🎯 OBJECTIVE
[Describe WHY this task exists. What is the ultimate business goal or "North Star" for this automation?]

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** [Describe the starting data or event]
- **Transformation Rules:** [Step-by-step "If-Then" logic for the AI to follow]
- **Hard Constraints:** [List what the AI must NEVER do or specific rules it must follow]
- **Final Goal:** [Define what a "perfect" execution looks like]

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | [e.g., 2 hours/day] | [e.g., 5 mins/day] |
| **Accuracy/Cost** | [Current state] | [Expected state] |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** [Link/Path to the Verified Source of Truth]
- **Data Source B:** [Link/Path to secondary verified data]
- **Verification Rule:** [How the AI confirms the data is current/valid]

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** [Action if USoT data is missing or corrupted]
- **System Failure:** [Who to notify and what the manual fallback is]

# 📑 AUDIT TRAIL
- **Created Date:** [YYYY-MM-DD]
- **Last Modified:** [YYYY-MM-DD]
- **Change Notes:** [Briefly describe any updates to the logic or data sources]