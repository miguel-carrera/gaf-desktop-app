---
name: gaf-complexity-decomposer
description: >
  Classifies a GAF task as SIMPLE, MID_COMPLEX, or COMPLEX using framework
  tier rules, then produces a modular implementation plan with clear module
  boundaries, interface contracts, and validation gates. Use when scoping new
  tasks, breaking down large automation requests, or planning a major refactor.
---

# GAF Complexity Decomposer

## Role

Apply GAF complexity tier rules to classify a task and produce a concrete,
phase-aware implementation plan. For non-SIMPLE tasks, define module boundaries
so each module can be built and validated independently before orchestration.

---

## Required Inputs

Gather before classification:

| Field | Notes |
|---|---|
| Problem statement | What the automation needs to do |
| Expected outputs | What gets produced / where it goes |
| Data sources | Which storage nodes and entities are involved |
| Trigger type | `EVENT`, `SCHEDULE`, or `MANUAL` |
| Logic / decision points | Any branching, conditions, or transformations |
| Hard constraints | What must never happen |
| Operational constraints | SLA, reliability requirements, ownership |

If the problem statement is ambiguous, ask one clarifying question before classifying.

---

## Step 1 — Classify Using Tier Rules

Reference: `gaf-core-knowledge/docs/task-complexity-tiers.md`

| Tier | Classification Rule |
|---|---|
| **SIMPLE** | Single trigger → single action. One data source, one output, minimal branching. |
| **MID_COMPLEX** | Multi-source reference → data transformation/synthesis → output. Requires the agent to synthesize or transform data. Typically orchestrates 2–3 independently validated Simple tasks. |
| **COMPLEX** | Dynamic logic → multi-system orchestration → conditional outcomes. Multiple decision points, high-stakes outputs, multiple storage systems. Must be decomposed into Simple modules before any implementation begins. |

**Decision rules:**
- If the task requires more than one decision point OR references more than two disparate data schemas → classify as **MID_COMPLEX** or **COMPLEX**.
- If a COMPLEX task is being considered as a single implementation unit → it must be decomposed first. Never build COMPLEX as a monolith.
- MID_COMPLEX tasks may be implemented as a single task folder with 2–3 internal modules under `scripts/`.
- COMPLEX tasks require explicit module plan with independent build + validation per module.

State your chosen tier and the specific rule(s) that determined it.

---

## Step 2 — For SIMPLE Tasks

Confirm the task fits in a single `Test/{task_id}/` folder with:
- One `run.js` entrypoint
- Minimal or no `scripts/` modules
- One read, one write/action

Produce a single-task plan:
- Inputs and outputs
- The one data source and entity
- The one action
- Validation checkpoint (schema check before write)

Route to `gaf-task-bootstrapper` to create artifacts.

---

## Step 3 — For MID_COMPLEX Tasks

The task lives in a single `Test/{task_id}/` folder. Internal Simple modules live in `scripts/` and are invoked by `run.js`. Do **not** create separate task folders or Task Registry entries for internal modules.

Define:

**Module breakdown** (2–3 modules):
```
Module A: {name}
  - Responsibility: {what it does}
  - Input: {fields/sources}
  - Output: {what it produces}
  - Storage: {storage_id, entities}

Module B: {name}
  ...
```

**Interface contract between modules:**
- What Module A passes to Module B (field names, types)
- Shared state or intermediate data (how it is stored between modules)

**Implementation sequence:**
1. Build and validate Module A first
2. Build and validate Module B independently
3. Integrate in `run.js`

**Validation gate per module:**
- Module A: schema check on inputs, unit test on transformation
- Module B: schema check on output before write

---

## Step 4 — For COMPLEX Tasks

COMPLEX tasks must be decomposed into Simple (Tier 1) modules. Each module is:
- Built independently
- Validated independently using the 4-Step Protocol
- Only orchestrated after all modules pass validation

**Decomposition output:**
```
Task: {task_id} [COMPLEX]

Module 1: {module-name}
  - Tier: SIMPLE
  - Responsibility: {single action}
  - Input: {source, fields}
  - Output: {destination, fields}
  - Dependencies: none / Module N

Module 2: {module-name}
  - Tier: SIMPLE
  ...

Orchestration (run.js):
  - Logic flow: Module 1 → Module 2 (conditional: if X) → Module 3
  - State management: {how state passes between modules}
  - Failure handling: {which module failure triggers what protocol}
```

**All modules live inside `Test/{task_id}/scripts/`**. Do not create separate `Test/{module-name}/` folders unless the module is explicitly intended as a standalone reusable task across multiple workflows.

**Build sequence:**
1. Module 1: build → validate (Phase 3 checklist) → ✅
2. Module 2: build → validate → ✅
3. Orchestration layer: `run.js` wires validated modules → integration test

**Validation gate per module:**
- Each module must pass its own schema check and unit test before the next module begins.

---

## Step 5 — Identify Shared Library Candidates

List any logic that could be a shared library (reused across tasks):
- If a module is used in 2+ tasks → candidate for `shared/clients/` or `shared/utils/`
- Note: must be published via `node scripts/publish-library.js` before referencing in `manifest.yaml`

---

## Output Format

```
## Complexity Classification

**Tier:** [SIMPLE | MID_COMPLEX | COMPLEX]
**Rule applied:** [exact rule from tier definitions]
**Rationale:** [one paragraph]

## Module Plan

[For SIMPLE: single task plan]
[For MID_COMPLEX/COMPLEX: module breakdown as above]

## Interface Contracts

[Inputs/outputs between modules]

## Phased Implementation Order

1. [Module or step]
2. [Module or step]
...

## Validation Gate per Phase/Module

| Module | Gate |
|---|---|
| Module A | [what must pass before next step] |
| Module B | ... |

## Shared Library Candidates

[list, or "none"]

## Recommended Next Step

[Route to gaf-task-bootstrapper **once, for the parent task only**, with
complexity_tier confirmed. The parent task_id is the single catalog entry.

Do NOT run gaf-task-bootstrapper for individual modules. Modules are
implemented as files inside `Test/{task_id}/scripts/` — they are never
registered in the Task Catalog, never get their own task folder, and are
never treated as standalone tasks.

If artifacts already exist for the parent, route to
gaf-manifest-doc-consistency-auditor instead.]
```

---

## Guardrails

- Never build a COMPLEX task as a single opaque implementation. If the user pushes back, explain that decomposition is a mandatory framework rule.
- Never create separate `Test/{sub-task-id}/` folders or separate Task Registry entries for internal MID_COMPLEX/COMPLEX sub-modules. Only the parent task is registered. Modules are `scripts/` files, not tasks.
- Never run gaf-task-bootstrapper for a module. If a module grows into a genuinely reusable standalone task, it must be explicitly promoted and given its own `task_id` by the user — never auto-promoted during decomposition.
- Prefer decomposition that minimizes cross-module coupling (each module reads from USoT directly rather than passing large state blobs).
- If required inputs are missing, ask before classifying — a wrong tier early causes rework in all three phases.
