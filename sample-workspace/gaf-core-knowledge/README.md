# Core Knowledge

**The Brain (Control Plane) of the Gitarius Automation Framework (GAF).**

This repository is the **Control Plane** of GAF—the "Brain" that contains no execution logic (code), but instead houses the "Laws" and "Maps" that define how the entire automation ecosystem must behave. It acts as the **Unified Source of Truth (USoT)**.

This is a **template** repository for the core-knowledge of a real project. Copy it (or use it as a submodule), then replace the example storage nodes, schemas, and placeholders with your project's actual definitions. The rules, schemas, and system instructions here define *how* every automation and AI agent must use data and *where* it lives. It does not contain executable code—only definitions and prompts. All paths in this repository are relative to the core-knowledge root (the folder containing `storage-registry/`, `task-registry/`, `schemas/`, `prompts/`, `templates/`, `docs/`). The folder name is project-specific.

**Note:** Core-knowledge is used at *build time* when creating automations. At *run time*, the automations library (your project's folder containing Production/, Test/, shared/, logs/) must be able to execute any automation without needing this repository.

## The Brain Components

This repository contains seven core components that form the Control Plane:

- **Project Config** (`project-config.yaml`) — Project-level preferences (e.g., automation runtime such as Python or Node.js, and language). Set during initial setup.
- **Storage Map** (`storage-registry/storage-map.yaml`) — Master directory mapping every data entity to its physical location and connection metadata
- **Data Dictionary** (`storage-registry/data-dictionary.yaml`, rendered to `data-dictionary.md`) — Semantic layer defining what every data field means. **Governed:** change via `scripts/register-entity.js` only (see `docs/brain-write-policy.md`).
- **Schema Registry** (`schemas/`) — Technical blueprints (SQL, JSON) for data validation
- **Task Registry** (`task-registry/task-catalog.yaml`) — Central catalog of all identified tasks; tracks STATUS (DRAFT, APPROVED, IN_DEVELOPMENT, VALIDATED, ACTIVE, DEPRECATED), and in each task's `production` record what is live
- **Environment Reference** (`storage-registry/env-reference-*.md`) — Credential mapping guide for Test and Production environments
- **System Instructions** (`prompts/agent-workflow.md`) — Foundational operating procedures and behavioral constraints

---

## For AI agents: start here

1. **Read [docs/brain-write-policy.md](./docs/brain-write-policy.md)** — Operational registry files must be changed **only** via `scripts/` (never edit catalog, storage map, data-dictionary YAML, project-config, or schemas by hand).
2. **Read [docs/concepts.md](./docs/concepts.md)** — Core framework concepts with **agent rules** for USoT, Knowledge Hub, Quality Gates, and Verification Rules. Agents must align with these concepts.
3. **Follow [prompts/agent-workflow.md](./prompts/agent-workflow.md)** — 4-step protocol (for *running* a task), storage rules, template routing, and conventions. **Never assume or pick a task:** when asked to run the process or automate something, always ask the user for the task information first (or confirm which existing task to run), then implement.

From there, use the **storage-registry** (storage-map, data-dictionary, env-reference-test, env-reference-production), **task-registry** (task-catalog), and **schemas/** as the single source of truth for all data access and task discovery.

---

## For humans

- **The 5 operational workflows:** [docs/operational-workflows.md](./docs/operational-workflows.md) — Step-by-step guide for Register, Automate, Improve, Deploy, and Run workflows
- **The 3-phase automation lifecycle:** [docs/3-phase-process.md](./docs/3-phase-process.md) — Complete guide to Phase 1 (Intake & Documentation), Phase 2 (Implementation), and Phase 3 (Validation & Testing)
- **Node task runtime layout:** Per-task entrypoint is `run.js`; internal task modules/subtasks live in `scripts/` and are orchestrated by `run.js`
- **Concepts and terminology:** [docs/concepts.md](./docs/concepts.md) — Framework concepts (also foundational for agents; contains agent rules)
- **Task complexity tiers:** [docs/task-complexity-tiers.md](./docs/task-complexity-tiers.md) — SIMPLE, MID_COMPLEX, COMPLEX classifications
- **How requirement intake maps to artifacts:** [docs/intake-to-artifacts.md](./docs/intake-to-artifacts.md) — Detailed Phase 1 guide for mapping requirements to GAF artifacts
- **Templates:** [templates/TEMPLATE_INDEX.md](./templates/TEMPLATE_INDEX.md) — Documentation templates for each lifecycle phase
- **Registered tasks catalog:** [task-registry/task-catalog.yaml](./task-registry/task-catalog.yaml) — Updated via `scripts/register-task.js` / `deploy-task.js` (see `docs/brain-write-policy.md`)
- **Required environment variables:** [storage-registry/env-reference-test.md](./storage-registry/env-reference-test.md) (test) | [storage-registry/env-reference-production.md](./storage-registry/env-reference-production.md) (production)

## License

Copyright 2025 Miguel Carrera. Licensed under the [Apache License 2.0](LICENSE).