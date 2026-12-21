import path from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import type { Issue, Registry } from '../adapter/types';
import { errorMessage, readText } from './files';

const properties = z.record(z.string(), z.unknown());
const storageMapSchema = z.object({ storage_nodes: z.record(z.string(), properties).nullish() });
const dictionarySchema = z.object({
  entities: z.array(z.looseObject({ entity_id: z.string(), kind: z.string() })).nullish(),
});

/** Reads the tables in allowed-values.md: one "## " heading per table. */
export function parseAllowedValues(markdown: string): Registry['allowedValues'] {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((section) => ({
      title: section.split(/\r?\n/, 1)[0]?.trim() ?? '',
      values: [...section.matchAll(/^\|\s*`([^`]+)`\s*\|\s*(.*?)\s*\|\s*$/gm)].map((row) => ({
        value: row[1] ?? '',
        meaning: row[2] ?? '',
      })),
    }))
    .filter((section) => section.values.length > 0);
}

export async function readRegistry(brainPath: string): Promise<Registry> {
  const issues: Issue[] = [];

  /** One unreadable file is reported without hiding the others. */
  async function read<T>(file: string, parser: (content: string) => T, empty: T): Promise<T> {
    try {
      const content = await readText(path.join(brainPath, file));
      if (content !== undefined) return parser(content);
      issues.push({ code: 'missing-file', message: `${file} is missing.`, file });
    } catch (error) {
      const message = `${file} can't be read: ${errorMessage(error)}`;
      issues.push({ code: 'invalid-file', message, file });
    }
    return empty;
  }

  const [storageNodes, entities, allowedValues] = await Promise.all([
    read<Registry['storageNodes']>(
      'storage-registry/storage-map.yaml',
      (content) =>
        Object.entries(storageMapSchema.parse(parse(content)).storage_nodes ?? {}).map(
          ([id, node]) => ({ id, properties: node }),
        ),
      [],
    ),
    read<Registry['entities']>(
      'storage-registry/data-dictionary.yaml',
      (content) =>
        (dictionarySchema.parse(parse(content)).entities ?? []).map(
          ({ entity_id, kind, ...rest }) => ({ id: entity_id, kind, properties: rest }),
        ),
      [],
    ),
    read('schemas/allowed-values.md', parseAllowedValues, []),
  ]);
  return { storageNodes, entities, allowedValues, issues };
}
