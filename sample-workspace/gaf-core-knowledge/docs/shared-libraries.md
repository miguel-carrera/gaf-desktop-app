# Shared Libraries (Definition and Versioning)

This document defines what a **shared library** is in the GAF automations library, how **published** libraries are named and versioned, and the rule that **published libraries are immutable**.

---

## Scope

Shared libraries live under `shared/` (relative to the automations library root; e.g. `shared/clients/`, `shared/utils/`). They are reused across automations (e.g. Google Drive client, log writer). Each library belongs to a **category** (e.g. `clients`) and is identified by a **library name** (e.g. `log-writer`, `google-drive`).

---

## Development vs Published

| State        | Folder name pattern        | Meaning |
|-------------|-----------------------------|--------|
| **Development** | `<lib-name>` only           | The library is under active development. There is exactly one dev folder per library (e.g. `shared/clients/log-writer`). This folder can be changed at any time. |
| **Published**   | `<lib-name>_v<n.n.n>`       | The library has been released at a specific version. Version uses **major.minor.patch** (e.g. `log-writer_v1.0.0`, `google-drive_v2.1.3`). Multiple published versions of the same library can coexist. |

A library is **published** when it has at least one versioned folder following the pattern `<lib-name>_v<n.n.n>`. A folder that contains only the library name (no `_v...`) is **not** published; it is in development.

---

## Version format and management

- **Format:** Strict semantic version: `major.minor.patch` (non-negative integers), e.g. `1.0.0`, `2.1.3`.
- **Bump rules:**
  - **Major:** Breaking or major changes → `x.0.0`.
  - **Minor:** New, backward-compatible behavior → `x.y.0`.
  - **Patch:** Backward-compatible fixes or small changes → `x.y.z`.
- **Publishing:** The **development** folder (no version in the name) is the source for a new release. Publishing creates a **new** folder `<lib-name>_v<n.n.n>` by copying from the dev folder. The next version is computed by bumping (major, minor, or patch) from the **latest existing published version** for that library; if none exist, the first version is typically `1.0.0` (major from 0.0.0).

Use the script `scripts/publish-library.js` (in the core-knowledge root) to publish: it resolves the next version and copies the dev folder to the versioned folder. See `scripts/README.md` for usage.

---

## Immutability of published libraries

**Published libraries are immutable.** Once a versioned folder `<lib-name>_v<n.n.n>` exists, it must **not** be modified for any reason.

- No edits, no deletions of files, no overwrites inside that folder.
- No “republishing” or “replacing” the same version. If a mistake was made, release a new version (e.g. patch bump) instead of changing the existing one.
- Automations and manifests that depend on a given version (e.g. `clients/log-writer_v1.0.0`) can rely on that path remaining unchanged for the lifetime of the project.

This rule ensures reproducible builds, stable references in task manifests, and a clear audit trail of what was released.

---

## References

- **Publish script:** `scripts/publish-library.js` (and `scripts/README.md` in the core-knowledge root).
- **Automations library layout:** See the automations library README for the shared/ structure (paths relative to library root).
