# GAF Concepts

Definitions of core terms used across the Gitarius Automation Framework. Agents and automations must align with these concepts. This repo is the **template** that instantiates them (storage-registry, schemas, prompts); customize those artifacts for your project while keeping the concepts consistent.

---

## Unified Source of Truth (USoT)

The **Unified Source of Truth** is the set of verified, authoritative data that all automations and agents are required to use for a given domain. No automation should pull from ad-hoc or unverified sources when USoT data exists.

- **Where it is expressed:** For each automation, the USoT is declared in the **task-definition** (PRIMARY_SOURCE, REQUIRED_FIELDS) and in the **automation doc** (DATA LINEAGE / USoT). The actual data lives in the **Storage** pillar (relational_db, object_store, vector_store) and is discovered via `storage-map.yaml` and `data-dictionary.yaml` (human view: generated `data-dictionary.md`).
- **Agent rule:** Always read from the storage nodes and entities listed in the task's manifest and task-definition. Never substitute an external or unlisted source when the task specifies a USoT location.

---

## Knowledge Hub

The **Knowledge Hub** is the single reference point for *how* to access and interpret data. In GAF it is implemented by:

- **storage-registry/** — `storage-map.yaml` (where data lives, how to connect), `data-dictionary.yaml` (what fields mean; `data-dictionary.md` is generated), `env-reference-test.md` and `env-reference-production.md` (required env vars per environment; human-edited).
- **schemas/** — Technical definitions (SQL, vector metadata, cache patterns, allowed values).

Agents and scripts must use the Knowledge Hub (this repo's storage-registry + schemas) as the exclusive reference for connection metadata, entity semantics, and schema validation. There is no second source for "where to connect" or "what this field means."

---

## Quality Gates

**Quality Gates** are checks that ensure data and outputs meet the framework's rules before they are used or persisted.

- **Schema compliance:** Before writing to any storage, validate payloads against `schemas/db-tables.sql` and `storage-registry/data-dictionary.yaml`. Never write to `relational_db` without validating against the corresponding SQL schema.
- **Validation checklist:** Before deployment, automations are checked via `validation-checklist-template.md` (storage registry compliance, no hardcoded secrets, scope limited to declared entities).
- **Agent rule:** Treat schema validation as a mandatory gate. If data does not match the schema, do not write it; surface an error and follow the task's failure protocol.

---

## Verification Rules

**Verification rules** define how the system (or the AI) knows that USoT data is current and valid. Examples: "Timestamp must be within 24h," "Row must have status = active."

- **Where they live:** In the **task-definition** as `DATA_INTEGRITY_CHECK`, and in the **automation doc** as `Verification Rule` (under DATA LINEAGE / USoT). Per-task failure protocol may reference what to do when verification fails.
- **Agent rule:** Before using a data source, check the task-definition and automation doc for verification rules. If the data does not satisfy them (e.g. stale, missing required fields), do not proceed as if it were valid; follow the task's failure protocol and document if required (e.g. incident report).

---

## Declarative Access (No Ghost Data)

**Declarative Access** is the strict rule governing the relationship between automations ("Hands") and the data sources they are permitted to access. It ensures that every data access is explicitly declared and authorized.

- **Where it is expressed:** Every automation must declare its data dependencies in its **task manifest** (`manifest.yaml`). The manifest explicitly lists which storage nodes and entities the automation is authorized to access. This declaration is enforced during validation and runtime.
- **Agent rule:** A "Hand" (automation) is **strictly forbidden** from accessing any data source not explicitly declared in its Task Manifest. Never read from or write to storage nodes or entities that are not listed in the manifest's `storage_dependencies`. If you need access to additional data, the manifest must be updated first, and the change must go through the validation process.

---

## Modular Assembly

**Modular Assembly** is the principle that complex systems should not be automated as a single, monolithic entity. Instead, complex tasks are decomposed into simple, individually validated modules that can be assembled together.

- **Where it is expressed:** Complex tasks are broken down into their component parts, each implemented as a separate automation in the automations library (folder containing Production/, Test/, shared/, logs/). The decomposition is documented in task-definitions, and complex workflows orchestrate multiple simple tasks. Task complexity tiers (SIMPLE, MID_COMPLEX, COMPLEX) in `docs/task-complexity-tiers.md` guide this decomposition.
- **Agent rule:** When building a complex automation, first identify if it can be decomposed into simpler tasks. Each simple task should be built and validated independently using the 4-step protocol. Only after individual modules are validated should they be orchestrated into a complex workflow. Never attempt to build a complex, multi-step automation as a single unit without first validating its component parts.

---

## Declarative Governance

**Declarative Governance** ensures that business rules are stored centrally in "The Brain" (core-knowledge) and automatically flow down to all automations ("Hands"). This creates a single source of truth for rules, schemas, and data definitions.

- **Where it is expressed:** All rules, schemas, and data definitions live in **core-knowledge** (storage-registry, schemas, data-dictionary). When these are updated, all automations automatically inherit the changes without requiring code modifications. The Brain components (Storage Map, Data Dictionary, Schema Registry) are the authoritative sources.
- **Agent rule:** Always reference the Brain (core-knowledge) as the authoritative source for rules, schemas, and data definitions. Never hard-code business logic or data structures that should be defined in the Brain. When a schema or rule changes in the Brain, all automations must immediately follow the new definition. **Update governed Brain files only via `scripts/`** (see `docs/brain-write-policy.md`), not by editing registry YAML/SQL/Markdown directly.

---

## Shared Libraries (Published and Immutable)

**Shared libraries** in `shared/` (relative to the automations library root; e.g. clients, utilities) can be in **development** (folder name = `<lib-name>`) or **published** (folder name = `<lib-name>_v<n.n.n>` with major.minor.patch). Only the development folder is changed; publishing creates a new versioned folder by copying from it.

- **Published libraries are immutable.** Once a versioned folder exists (e.g. `log-writer_v1.0.0`), it must never be modified, overwritten, or "re-released." Fixes or changes require publishing a new version (e.g. patch bump to `1.0.1`).
- **Where it is expressed:** Full definition, version rules, and immutability are in [shared-libraries.md](./shared-libraries.md). The publish script is `scripts/publish-library.js`.
- **Agent rule:** Do not edit or delete anything inside a published versioned folder (`*_v<n.n.n>`). Reference only the version your task declares in its manifest; do not assume you can change a published library in place.
