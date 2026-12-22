# Automations Library

**The Hands (Data Plane) of the Gitarius Automation Framework (GAF).**

This repository contains the execution scripts and connectors that run GAF automations. It works in tandem with **core-knowledge** (the Brain), which defines the rules, schemas, and storage mappings. The core-knowledge folder name is project-specific.

All paths in this library are relative to the library root (the folder that contains `Production/`, `Test/`, `logs/`, and `shared/`). Do not reference the library folder by name; it may differ per implementation.

## Build vs. Run: No Runtime Dependency on core-knowledge

- **Build time**: When *building* an automation, use core-knowledge as the source of truth. Consult storage-map, data-dictionary.yaml (generated `.md` for humans), schemas, env-reference, and templates. Governed Brain files are updated via core-knowledge `scripts/` only.
- **Run time**: The automations library must be able to **run any automation without needing core-knowledge**. Each task folder must be self-contained for execution. Connection details come from environment variables (set per env-reference), or from a git-ignored config file when running locally. Do not import, read, or reference core-knowledge files at runtime.

## Root folder structure

The library root must contain **only** these four folders. No other root-level directories are permitted.

| Folder | Purpose |
|--------|---------|
| **Production** | Production environment. Contains validated automations deployed from Test. Tasks run against live data. |
| **Test** | Development and validation environment. New automations are created and tested here before deployment. |
| **logs** | Local storage for automation run logs. Automations write execution logs here (or to the path configured in `AUTOMATION_LOG_DIR`). |
| **shared** | Shared code, utilities, and clients used across automations (e.g., storage connectors, common helpers). Always import from here instead of duplicating code per task. Development happens in an unversioned folder (e.g. `google-drive/`); published versioned folders (`<name>_v<n.n.n>`) are **immutable**. See the core-knowledge repository's docs (e.g. `docs/shared-libraries.md`) for the full workflow. |

### Structure overview

```
/
├── Production/          # Deployed, active automations
│   └── {task_id}/
├── Test/                # Development & validation
│   └── {task_id}/
├── logs/                # Run logs (local)
└── shared/              # Shared utilities & clients
```

Each task lives in `Production/{task_id}/` or `Test/{task_id}/` with its own `manifest.yaml`, `task-definition.md`, and implementation files.

---

### Shared code (`shared/`)

**shared** — Shared utilities and clients used across automations (e.g., storage connectors, common helpers). Always import from this folder instead of duplicating code in individual tasks.

Published shared libraries use the `<name>_v<n.n.n>` naming convention (for example, `google-drive_v1.0.0`, `log-writer_v1.0.0`) and are **immutable once published**. Once a version is in use, do not modify its code or docs.

**Published in this template (v1.0.0):** `clients/google-drive_v1.0.0`, `clients/log-writer_v1.0.0` (from dev folders via `node scripts/publish-library.js` in core-knowledge). Reference these versioned paths in task `manifest.yaml` for deploy.

**To change a client**, edit the unversioned dev folder (e.g. `google-drive/`), then publish a new version (`publish-library.js`) and update manifests to the new `_v*.*.*` folder.


## For AI agents

1. **Build self-contained automations**: Use core-knowledge during build, but ensure the automation runs without it. No runtime reads of storage-map, schemas, or any core-knowledge files. Use env vars for all connection details, or a git-ignored config file when running locally. Never put secrets in code.
2. **Create new automations** in `Test/{task_id}/` only. Never create tasks directly in Production.
3. **Shared code** belongs in `shared/`. Reference it from task implementations; do not duplicate.
4. **Logs** should be written to `logs/` (or the path in `AUTOMATION_LOG_DIR`). Log field semantics come from the `file_log` entity in core-knowledge `data-dictionary.yaml` (at build time).
5. **Deployment** uses core-knowledge: `node scripts/deploy-task.js <task_id>` after Phase 3 validation (see `docs/operational-workflows.md` §4).

See **core-knowledge** for schemas, storage maps, task registry, and agent workflow instructions.

## License

Copyright 2025 Miguel Carrera. Licensed under the [Apache License 2.0](LICENSE).
