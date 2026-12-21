# Task Complexity Tiers

Every automation is classified as **SIMPLE** (Tier 1), **MID_COMPLEX**, or **COMPLEX** (Tier 3). Use the same values in task-definition (`COMPLEXITY_TIER`) and in requirement intake. Agents can use the tier to set expectations (e.g. single-step vs multi-step, number of systems, decomposition requirements). The examples below are illustrative; replace with your project's typical tasks if helpful.

| Tier | Definition | Examples |
|------|-------------|----------|
| **SIMPLE** (Tier 1) | Single trigger → Single action. Direct, linear relationship between a single data point and a single action. Minimal logic and no data transformation. | Sending a Slack notification to a warehouse manager when a specific SKU falls below a "low stock" threshold in the USoT; Daily inventory restock alerts. |
| **MID_COMPLEX** | Multi-source reference → Data transformation/Synthesis → Output. Requires the AI to "think," synthesize, or transform existing data from the Unified Source of Truth before performing an action. | Generating SEO-optimized product listings by synthesizing technical spec sheets, category rules, and brand voice guidelines stored in the core-knowledge repository; Report generation from USoT. |
| **COMPLEX** (Tier 3) | Dynamic logic → Multi-system orchestration → Conditional outcomes. High-stakes tasks involving autonomous decision-making across multiple systems and logic branches. | An autonomous customer service agent that verifies a customer's loyalty status, cross-references real-time stock levels, and applies a dynamic, one-time discount code based on internal profitability rules; End-to-end return processing. |

---

## Modular Assembly Approach

**Complex tasks are not built as single units.** Following the **Modular Assembly** principle (see `docs/concepts.md`), complex (Tier 3) tasks must be decomposed into simple (Tier 1) modules:

- **Decomposition Rule:** If a task requires more than one "decision" or references more than two disparate data schemas, it must be broken down into sub-tasks.
- **Build Process:** Each simple sub-task is built and validated independently using the 4-Step Protocol. Only after individual modules pass validation should they be orchestrated into a complex workflow.
- **Orchestration:** Complex tasks are assemblies of validated "Lego blocks" (simple tasks). The focus is on **Logic Flow** and **State Management** between modules, not building a single 4-step sequence.

**MID_COMPLEX** tasks typically orchestrate 2-3 Simple Tasks that have each independently passed the 4-Step Protocol.

**Folder convention for decomposed tasks:** For MID_COMPLEX and COMPLEX tasks, all internal simple sub-task modules that belong to the same `task_id` must live inside the same `{environment}/{task_id}/` folder (as separate code files/functions). Do **not** create separate task folders or separate `task_id` entries in the Task Registry for these internal simple sub-task modules unless they are explicitly intended to be reused as standalone tasks across multiple workflows.

---

## Agent Guidance

### **SIMPLE (Tier 1):**
- One read (or one trigger), one write/notification.
- Minimal branching; validation is mostly "does data exist and pass verification rules?"
- Follow the 4-Step Protocol: Identify → Locate → Define & Validate → Construct.
- Focus: Ensuring the connection to the single data source is secure and consistent.

### **MID_COMPLEX:**
- Follow explicit logic steps and transformation rules in the task-definition and automation doc.
- Validate inputs and outputs against schemas.
- May orchestrate 2-3 simple tasks that have been independently validated.
- Follow the 4-Step Protocol for each component task.

### **COMPLEX (Tier 3):**
- **Do not build as a single 4-step sequence.** These tasks represent assemblies of multiple Tier 1 modules.
- First, decompose into simple tasks and build each independently.
- Focus on **Logic Flow** and **State Management** between validated modules.
- Respect hard constraints; write to automation log file and follow failure protocol.
- Consider handoff template if the work spans multiple agent sessions.
- Each component simple task must follow the 4-Step Protocol independently.

### **Universal Requirements (All Tiers):**
All tiers must:
- Respect the 4-Step Protocol (applied at the unit/simple task level).
- Use only declared storage nodes/entities from the task manifest.
- Validate against schemas before writing.
- Follow Declarative Access rules (no ghost data).
- Reference the Knowledge Hub (storage-registry + schemas) as the exclusive source.
