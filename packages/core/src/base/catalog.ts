import { parse } from 'yaml';
import { z } from 'zod';
import type { Issue } from '../adapter/types';
import { errorMessage } from './files';

export const CATALOG_FILE = 'task-registry/task-catalog.yaml';

/** YAML reads an unquoted 1.0 as a number, so numbers are accepted wherever text is expected. */
export const text = z.union([z.string(), z.number()]).transform(String);
const optionalText = text.nullish().transform((value) => value ?? '');

/** What is live, as written by deploy-task.js. The rest of an entry can be about an update. */
const productionSchema = z.object({ status: text, version: optionalText, location: text });

const entrySchema = z.object({
  name: text,
  status: text,
  location: text,
  environment: z.enum(['test', 'production']),
  version: optionalText,
  complexity_tier: optionalText,
  owner: optionalText,
  trigger: optionalText,
  business_goal: optionalText,
  success_metric: optionalText,
  registered_at: text.nullish(),
  /** Absent for a task that was never deployed, and in catalogs of older frameworks. */
  production: productionSchema.nullish(),
});

const catalogSchema = z.object({
  version: text,
  registered_tasks: z.record(z.string(), z.unknown()).nullish(),
});

export type CatalogEntry = z.infer<typeof entrySchema>;

export interface Catalog {
  entries: Map<string, CatalogEntry>;
  /** Every task ID in the file, including entries that couldn't be read. */
  ids: Set<string>;
  issues: Issue[];
}

/** Parses task-catalog.yaml. Throws if the file as a whole is unusable. */
export function parseCatalog(content: string): Catalog {
  let raw: unknown;
  try {
    raw = parse(content);
  } catch (error) {
    throw new Error(`The task catalog is not valid YAML: ${errorMessage(error)}`, { cause: error });
  }

  const file = catalogSchema.safeParse(raw);
  if (!file.success) {
    throw new Error(`The task catalog can't be read: ${z.prettifyError(file.error)}`);
  }
  if (!/^1(\.|$)/.test(file.data.version)) {
    throw new Error(
      `The task catalog uses version ${file.data.version}. This app supports version 1.`,
    );
  }

  const catalog: Catalog = { entries: new Map(), ids: new Set(), issues: [] };
  for (const [id, value] of Object.entries(file.data.registered_tasks ?? {})) {
    catalog.ids.add(id);
    const entry = entrySchema.safeParse(value);
    if (entry.success) {
      catalog.entries.set(id, entry.data);
    } else {
      catalog.issues.push({
        code: 'invalid-catalog-entry',
        message: `The catalog entry for "${id}" can't be read: ${z.prettifyError(entry.error)}`,
        file: CATALOG_FILE,
      });
    }
  }
  return catalog;
}
