import { parse } from 'yaml';
import { z } from 'zod';
import type { TaskManifest } from '../adapter/types';
import { text } from './catalog';
import { localFilesSchema } from './local-files';
import { parametersSchema } from './parameters';

export interface TaskDefinition {
  /** From the title line, "# task-id: Task name". */
  name?: string;
  /** The "- **KEY**: value" lines, by key. The first one wins. */
  fields: Map<string, string>;
}

export function parseTaskDefinition(markdown: string): TaskDefinition {
  const fields = new Map<string, string>();
  // deploy-task.js also accepts a plain "STATUS: value" line.
  const pattern = /^(?:\s*-\s*\*\*([A-Z_]+)\*\*:|(STATUS):)[ \t]*(.*?)[ \t]*\r?$/gm;
  for (const match of markdown.matchAll(pattern)) {
    const key = match[1] ?? match[2];
    if (key && match[3] && !fields.has(key)) fields.set(key, match[3]);
  }
  const name = /^#\s+[^:\r\n]+:\s*(.+?)\s*$/m.exec(markdown)?.[1];
  return { fields, ...(name && { name }) };
}

const list = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .nullish()
    .transform((value) => value ?? []);

const manifestSchema = z.object({
  effort_time: text.nullish(),
  shared_dependencies: list(
    z
      .object({ name: text.nullish(), folder: text.nullish() })
      .refine((value) => value.name || value.folder, 'Needs a name or a folder'),
  ),
  storage_dependencies: list(
    z.object({ storage_id: text, entities: list(text), access: list(text) }),
  ),
  failure_protocol: z
    .record(z.string(), text)
    .nullish()
    .transform((value) => value ?? {}),
  parameters: parametersSchema,
  // Only checked here. See task-data.ts.
  local_files: localFilesSchema,
});

/** Parses manifest.yaml. Throws if it isn't valid. */
export function parseManifest(content: string): TaskManifest {
  const result = manifestSchema.safeParse(parse(content));
  if (!result.success) throw new Error(z.prettifyError(result.error));
  const manifest = result.data;
  return {
    ...(manifest.effort_time && { effortTime: manifest.effort_time }),
    // deploy-task.js also falls back to the name when there is no folder.
    sharedDependencies: manifest.shared_dependencies.map(({ name, folder }) => ({
      name: name ?? folder ?? '',
      folder: folder ?? name ?? '',
    })),
    storageDependencies: manifest.storage_dependencies.map((dependency) => ({
      storageId: dependency.storage_id,
      entities: dependency.entities,
      access: dependency.access,
    })),
    failureProtocol: manifest.failure_protocol,
    parameters: manifest.parameters,
  };
}
