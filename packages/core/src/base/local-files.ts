import { parse } from 'yaml';
import { z } from 'zod';

/** Folders with code or logs. Data never belongs there. */
const RESERVED = new Set(['test', 'production', 'shared', 'logs', 'node_modules']);

/** Whether the first folder of a path in the library is for code or logs. */
export const isReserved = (folder: string): boolean => {
  const [first = ''] = folder.split(/[\\/]/);
  return first.startsWith('.') || RESERVED.has(first.toLowerCase());
};

/** Why a folder pattern can't be used. The rules are the same as in update-project-config.js. */
function findPatternProblem(pattern: string): string | undefined {
  const parts = pattern.replace(/\/$/, '').split('/');
  if (
    /[\\:\p{Cc}]/u.test(pattern) ||
    parts.some((part) => !part.trim() || part === '.' || part === '..')
  ) {
    return 'Folders are relative to the automations library, with "/" and without ".."';
  }
  if (/[{}]/.test(pattern.replace(/\{[a-z][a-z0-9_]*\}/g, ''))) {
    return 'Write placeholders like {client_id}';
  }
  if (parts[0]?.includes('{') || isReserved(pattern)) {
    return 'Start with a folder for data, not with code, logs, or a placeholder';
  }
  return undefined;
}

/** Folder patterns, or "none" if there are no such files on this computer. */
export type FolderPatterns = string[] | 'none';

const patternsSchema = z
  .union([z.string(), z.array(z.string()).min(1)], 'Needs a folder, a list of folders, or none')
  .transform((value, context): FolderPatterns => {
    if (value === 'none') return value;
    const patterns = [value].flat();
    for (const pattern of patterns) {
      const message = findPatternProblem(pattern);
      if (message) context.addIssue({ code: 'custom', message: `${message}: ${pattern}` });
    }
    return patterns.map((pattern) => pattern.replace(/\/$/, ''));
  });

/** What a manifest says about the files of its task. It overrides the workspace's folders. */
export const localFilesSchema = z
  .strictObject({ input: patternsSchema.nullish(), output: patternsSchema.nullish() })
  .nullish();

const configSchema = z.object({
  local_filesystem: z
    .object({
      inputs_path: patternsSchema.nullish(),
      outputs_path: patternsSchema.nullish(),
      env_values: z
        .object({ test: z.string().default('Test'), production: z.string().default('Production') })
        .default({ test: 'Test', production: 'Production' }),
    })
    .nullish(),
});

function parseWith<T>(schema: z.ZodType<T>, file: string, content: string): T {
  const result = schema.safeParse(parse(content) ?? {});
  if (result.success) return result.data;
  throw new Error(`${file} can’t be used.\n${z.prettifyError(result.error)}`);
}

export function parseConfigFolders(content: string) {
  const { local_filesystem: found } = parseWith(configSchema, 'project-config.yaml', content);
  return {
    input: found?.inputs_path ?? undefined,
    output: found?.outputs_path ?? undefined,
    environments: found?.env_values ?? { test: 'Test', production: 'Production' },
  };
}

export function parseManifestFolders(content: string, file: string) {
  // Another problem in the manifest is reported with the task, and doesn't matter here.
  if (!/^\s*["']?local_files["']?\s*:/m.test(content)) return {};
  const { local_files: found } = parseWith(
    z.object({ local_files: localFilesSchema }),
    file,
    content,
  );
  return { input: found?.input ?? undefined, output: found?.output ?? undefined };
}
