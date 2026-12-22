---
name: gaf-shared-library-release-guard
description: >
  Enforces GAF shared library governance: detects edits inside published versioned
  folders, validates semver bump reasoning, and guides the release flow for new
  versions via publish-library.js. Use when modifying shared clients or utilities
  under shared/, preparing to publish a new library version, or reviewing shared
  library changes.
---

# GAF Shared Library Release Guard

## Role

Keep published shared library versions immutable and ensure all changes go
through the correct versioned release flow. A published folder (`*_v<n.n.n>`)
is permanent — any change requires a new version.

---

## Library Structure Reference

Reference: `gaf-core-knowledge/docs/shared-libraries.md`

```
shared/
  {category}/
    {lib-name}/            ← development folder (mutable, active work)
    {lib-name}_v1.0.0/    ← published (IMMUTABLE)
    {lib-name}_v1.1.0/    ← published (IMMUTABLE)
    {lib-name}_v2.0.0/    ← published (IMMUTABLE)
```

**State rules:**
- Folder without `_v<n.n.n>` suffix → **development** (mutable)
- Folder with `_v<n.n.n>` suffix → **published** (immutable, forever)

---

## Required Inputs

- Category and library name (e.g. `clients/log-writer`)
- Description of the change being made
- Automations library root path

---

## Step 1 — Detect Edits Inside Published Folders

Before making or accepting any file changes, check:

1. Identify the target file path.
2. If it matches the pattern `shared/{category}/{lib-name}_v{n.n.n}/...` → it is inside a published folder.
3. **Stop immediately** — do not apply the edit.

Report:
```
VIOLATION: Attempted edit inside published folder
  Path: shared/{category}/{lib-name}_v{n.n.n}/{file}
  Published folders are immutable. No edits, deletions, or overwrites are permitted.
  Required action: Apply changes to the development folder (shared/{category}/{lib-name}/)
  then publish a new version.
```

---

## Step 2 — Confirm Development Folder Exists

1. Check that `shared/{category}/{lib-name}/` (no version suffix) exists.
2. If only versioned folders exist (no dev folder): instruct the user to create the development folder by copying the latest published version as a starting point.
3. All changes must be made in the development folder.

---

## Step 3 — Determine the Correct Version Bump

Read all existing published version folders for this library to find the **latest published version**.

If no published versions exist → first release will be `1.0.0`.

Apply semver bump rules:
| Change type | Bump | Example |
|---|---|---|
| Breaking or major changes | Major: `x.0.0` | `1.2.3 → 2.0.0` |
| New backward-compatible behavior | Minor: `x.y.0` | `1.2.3 → 1.3.0` |
| Backward-compatible fixes or small changes | Patch: `x.y.z` | `1.2.3 → 1.2.4` |

Ask the user to confirm the bump type if it is not clear from the change description.

---

## Step 4 — Check Dependents Can Migrate

Before publishing, identify all tasks that reference the current version:

1. Search `manifest.yaml` files across `Test/` and `Production/` for `folder: {category}/{lib-name}_v{old-version}`.
2. List all dependents.
3. Confirm whether the change is backward-compatible:
   - If **non-breaking**: dependents can stay on their current version; they migrate at their own pace.
   - If **breaking**: list all dependents and note that each must update its manifest to reference the new version and re-run Phase 3 validation before deployment.

---

## Step 5 — Publish the New Version

**Do not manually copy the development folder.** Use the publish script:

```bash
# From core-knowledge root
node scripts/publish-library.js {category} {lib-name} [major|minor|patch]
```

Example:
```bash
node scripts/publish-library.js clients log-writer patch
```

The script:
- Resolves the next version from the latest published folder
- Copies the development folder to `shared/{category}/{lib-name}_v{new-version}/`

After publishing:
- The new versioned folder is immutable immediately.
- Development folder remains for future work.

---

## Step 6 — Update Manifests (if breaking change)

If the change is breaking, each dependent task must update its `manifest.yaml`:

```yaml
# Before
shared_dependencies:
  - name: log-writer
    folder: clients/log-writer_v1.0.0

# After
shared_dependencies:
  - name: log-writer
    folder: clients/log-writer_v2.0.0
```

After updating the manifest:
- Re-run `gaf-manifest-doc-consistency-auditor` for each affected task.
- Tasks in Production must go through Phase 2 (update) + Phase 3 (re-validate) before redeployment.

---

## Output

```
## Shared Library Release Guard: {category}/{lib-name}

### Result: COMPLIANT | VIOLATION

### Violation Detail (if applicable)
{description of the attempted immutable edit and required corrective action}

### Release Plan (if publishing)

Current latest version: {v or "none — first release"}
Proposed new version: {v}
Bump type: {major|minor|patch}
Rationale: {one sentence}

Dependents on current version:
  - {task_id}: Test/{task_id}/manifest.yaml
  - {task_id}: Production/{task_id}/manifest.yaml

Breaking change: YES | NO
Migration required: {list of tasks that must update manifests} | none

### Publish Command
  node scripts/publish-library.js {category} {lib-name} {bump}
  (run from core-knowledge root)

### Post-Publish Steps
{list, e.g. update dependent manifests, re-validate affected tasks}
```

---

## Guardrails

- Never silently overwrite or delete files inside a published versioned folder (`_v<n.n.n>`).
- Never manually copy the development folder — always use `publish-library.js`.
- If the versioning structure is ambiguous (multiple dev folders, conflicting version numbers), ask for explicit clarification before proposing a version bump.
- Do not publish if the development folder contains unresolved TODO markers in critical logic paths.
