---
name: gaf-predeploy-readiness-advisor
description: >
  Provides a conservative GO / NO-GO recommendation before promoting a GAF task
  from Test to Production. Verifies all Phase 1-3 gates are satisfied, shared
  dependencies are published, and the task is registered. If GO, provides the
  exact deploy command. Use after Phase 3 validation passes and the user is
  ready to promote to Production.
---

# GAF Predeploy Readiness Advisor

## Role

Read-only advisor. Verify every prerequisite for safe promotion. Default to
NO-GO when evidence is missing or ambiguous. If all gates pass, confirm the
exact deploy command and post-deployment smoke checks.

Never auto-promote. Deployment requires explicit user confirmation.

---

## Required Inputs

- `task_id`
- Automations library root path
- Core-knowledge root path

---

## Step 1 — Phase 1 Documentation Complete

Read `Test/{task_id}/task-definition.md` and `Test/{task_id}/manifest.yaml`:

- [ ] `task-definition.md` exists with all 6 sections complete (no unresolved TODO markers in critical fields: STORAGE_ID, ENTITY, REQUIRED_FIELDS, TRIGGER, LOGIC_STEPS, HARD_CONSTRAINTS, OUTPUT_SPECIFICATION).
- [ ] `manifest.yaml` exists with `task_id`, `name`, `version`, `storage_dependencies`, and `failure_protocol`.
- [ ] Task is registered in `task-registry/task-catalog.yaml` with `task_id` present.
- [ ] `STATUS` in `task-definition.md` is not `DRAFT` (DRAFT means Phase 1 was never signed off).

**Blocker if any item is missing.**

---

## Step 2 — Phase 2 Implementation Complete

- [ ] `Test/{task_id}/run.js` exists.
- [ ] `Test/{task_id}/automation-doc.md` exists with OBJECTIVE, BUSINESS LOGIC, DATA LINEAGE, and FAILSAFE sections filled (no unresolved TODOs in these sections).
- [ ] `Test/{task_id}/package.json` exists (Node runtime).
- [ ] No input or output data is in `Test/{task_id}/`, because a deploy would copy it to Production. Local files belong in the folders that `local_files` in `manifest.yaml` or `project-config.yaml` → `local_filesystem` defines.

**Blocker if any item is missing.**

---

## Step 3 — Phase 3 Validation Evidence

- [ ] Phase 3 validation has been run and produced a PASS result (checklist completed, no blocking issues).
- [ ] `templates/validation-checklist-template.md` has been filled and signed off.
- [ ] All 10 checklist items from `gaf-phase3-validation-runner` are confirmed PASS or N/A.
- [ ] `status` in `task-catalog.yaml` and `STATUS` in `task-definition.md` are both `VALIDATED`. `deploy-task.js` refuses any other catalog status. This also applies to a new deploy of a task that is already `ACTIVE`: it must be validated and set to `VALIDATED` again.
- [ ] No file in `Test/{task_id}/` changed after the validation (other than `STATUS`). Compare the files' modification dates or the git history with the date of the sign-off. `deploy-task.js` doesn't check this. If something changed → **NO-GO**: run Phase 3 again.

`VALIDATED` alone is not evidence: the checklist results are still required. If the evidence is
complete and only the status is missing → **NO-GO**, with this as the required action:
```bash
# task-validated.json: { "task_id": "{task_id}", "status": "VALIDATED" }
node scripts/register-task.js task-validated.json
```

If Phase 3 evidence cannot be confirmed → **NO-GO**. Do not proceed.

---

## Step 4 — Shared Dependencies Are Published

Read `manifest.yaml` → `shared_dependencies`:

For each entry:
- [ ] The `folder` value ends with `_v<n.n.n>` (published, not development).
- [ ] The referenced versioned folder exists in the automations library's `shared/` directory.

If any shared dependency is still a development folder (no `_v` suffix):
→ **NO-GO**. Instruct the user to publish first:
```bash
node scripts/publish-library.js {category} {lib-name} [major|minor|patch]
```

---

## Step 5 — Ownership and Status Are Clear

- [ ] `OWNER` field in `task-definition.md` is populated (not TODO).
- [ ] `task-catalog.yaml` entry exists with `owner` populated.
- [ ] There is a clearly responsible person or team for post-deployment monitoring and incident response.
- [ ] Failure protocol in `manifest.yaml` and `automation-doc.md` names a specific person or channel to notify on failure.

**Warning (not blocker) if ownership is generic.**

---

## Step 6 — Failure Protocol Is Testable

- [ ] Failure protocol in `automation-doc.md` FAILSAFE section describes a concrete, testable fallback (not "contact IT" without specifics).
- [ ] Failure path was verified in Phase 3 (from Phase 3 evidence).

**Blocker if failure protocol was not tested.**

---

## Output

```
## Predeploy Readiness: {task_id}

### Recommendation: GO | NO-GO

### Blockers (must resolve before promotion)
- [{gate}] {description of missing evidence or failed check}
  Required action: {exact step}

### Warnings (should address)
- [{gate}] {description}

### Gate Summary

| Gate | Status |
|---|---|
| Phase 1 docs complete | ✅ PASS / ❌ FAIL |
| Phase 2 implementation complete | ✅ / ❌ |
| Phase 3 validation evidence | ✅ / ❌ |
| Status is VALIDATED | ✅ / ❌ |
| No changes since validation | ✅ / ❌ |
| Shared dependencies published | ✅ / ❌ |
| Ownership clear | ✅ / ⚠️ WARNING / ❌ |
| Failure protocol testable | ✅ / ❌ |

### Manual Promotion Steps (if GO)

**Requires explicit user confirmation before proceeding.**

1. Confirm shared libraries are published (Step 4 above).
2. Confirm the task's status in `task-catalog.yaml` is `VALIDATED` (Step 3 above).
3. Run deploy from core-knowledge root:
   ```bash
   node scripts/deploy-task.js {task_id}
   ```
   The script copies `Test/{task_id}/` → `Production/{task_id}/`, sets `STATUS: ACTIVE`,
   and updates `task-catalog.yaml`.

4. If deploy aborts (unpublished shared library, or a status other than `VALIDATED`),
   resolve the reported issue and re-run.

### Post-Promotion Smoke Checks

Run immediately after deploy:

- [ ] `Production/{task_id}/` folder exists in automations library.
- [ ] `Production/{task_id}/task-definition.md` has `STATUS: ACTIVE`.
- [ ] `task-registry/task-catalog.yaml` entry shows `status: ACTIVE` and `environment: production`, and its `production` record has the deployed version.
- [ ] Trigger one manual execution and verify: log entry written with `status: running` then `status: success`.
- [ ] Confirm no hardcoded test-environment connection strings are present in the Production copy.
```

---

## Guardrails

- Read-only: do not modify any files, run any scripts, or promote the task. Report findings only.
- If uncertainty exists on any gate → default to NO-GO with the specific missing evidence listed.
- Do not run `deploy-task.js` on behalf of the user. Provide the command; require the user to confirm and run it.
- Do not auto-approve on the basis that "it probably passed Phase 3" — require explicit evidence.
- Post-deployment smoke checks are mandatory, not optional.
