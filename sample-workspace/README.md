# Sample workspace

A made-up GAF workspace for a small shop, used for tests and demos of the GAF Console. All data, owners, and run logs are invented.

- `gaf-core-knowledge/`: a copy of the Brain, with example tasks and storage definitions
- `gaf-automations-library/`: a copy of the library, with only the `log-writer` client and the example tasks

## Tasks

| Task | Status | What it is for |
|---|---|---|
| `customer-feedback-digest` | DRAFT | Unfinished definition with TODO markers |
| `shipping-label-batch` | APPROVED | Approved, not implemented |
| `invoice-file-renamer` | IN_DEVELOPMENT | **Always fails when run**: its input file is missing on purpose |
| `weekly-returns-report` | VALIDATED | **Runs for about 30 seconds**, so it can be watched and stopped |
| `daily-sales-summary` | ACTIVE | Healthy production task with a run history; runs successfully |
| `legacy-order-export` | DEPRECATED | Retired task with old runs; it can't be run |

## Deliberate mistakes

The Console should report each of these, and nothing else:

| Task | Mistake |
|---|---|
| `supplier-price-check` | The catalog says APPROVED, but `task-definition.md` says DRAFT |
| `newsletter-list-cleanup` | In the catalog, but has no task folder |
| `discount-code-importer` | Has a task folder, but isn't in the catalog |
| `low-stock-alert` | In production, but depends on the unpublished library `utils/csv-summary` |

Compare the catalog status with the definition in the folder that the catalog's `location` points to. After a deploy, the older copy in `Test/` keeps its previous status; that is normal.

## Run logs

Dates are fixed, so tests should treat **2026-12-21T12:00:00Z** as the current time. Two logs have no final status:

- `low-stock-alert`, started 2026-12-18: abandoned, should show as **Possibly interrupted**
- `daily-sales-summary`, started 2026-12-21 at 11:55: should show as **Running (unconfirmed)**

## Using it

Running tasks or scripts changes these files, so work on a copy:

```bash
cp -R sample-workspace /tmp/gaf-sample
```

The Brain's scripts need their dependency installed once per copy:

```bash
npm install --prefix /tmp/gaf-sample/gaf-core-knowledge/scripts
```

## Differences from the framework

- `VALIDATED` was added to the catalog by hand. The framework doesn't accept it yet, so `allowed-values.md` and `register-task.js` don't include it.
- The log-writer has a `config.json`, and its header comment uses the GAF name.
- The library's `.gitignore` is left out, because it would exclude the sample logs and input files.
- Copied from `gaf-core-knowledge` 587ad38 and `gaf-automations-library` 0a7b40f.
