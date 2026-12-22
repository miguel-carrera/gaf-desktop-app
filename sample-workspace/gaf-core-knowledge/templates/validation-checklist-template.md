### 2. `validation-checklist-template.md` (The "QA Gate")

**TEMPLATE:** Copy and fill (or use the markdown block below) for pre-deployment QA. Your docs emphasize "Information Integrity." This template is used by a **Reviewer Agent** to check the work of a **Developer Agent** before code is merged.

**Why it’s necessary:** It acts as an automated "Quality Gate" to ensure no Agent takes shortcuts that bypass your architecture.

```markdown
# ✅ QA_VALIDATION: [AUTOMATION_ID]

## 1. ARCHITECTURAL_ALIGNMENT
- [ ] **STORAGE_REGISTRY**: Does the code use `storage-map.yaml` (PASS/FAIL)
- [ ] **SCHEMA_COMPLIANCE**: Does the output match `schemas/db-tables.sql` and entity definitions in `storage-registry/data-dictionary.yaml` (PASS/FAIL)

## 2. SECURITY_CHECK
- [ ] **SECRETS**: Do all keys come from `env_vars`, or from a git-ignored config file when running locally? (No hardcoded keys found)
- [ ] **SCOPE**: Does the automation have access to ONLY the entities declared in its manifest?

## 3. PERFORMANCE_BENCHMARK
- **EST_TOKEN_COST**: [$ Amount]
- **EXECUTION_TIME**: [Seconds]