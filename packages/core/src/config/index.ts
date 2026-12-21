import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { AppConfigState, AppMode } from '../ipc/index';

/** The safest mode: used for new installs and whenever the config file can't be used. */
const DEFAULT_MODE: AppMode = 'readonly';

// Strict, so that a misspelled setting is reported instead of ignored.
const configSchema = z.strictObject({
  mode: z.enum(['readonly', 'developer']),
});

/** Reads the config file, creating it with the default mode if it doesn't exist. Never throws. */
export async function loadConfig(file: string): Promise<AppConfigState> {
  const fallback = (problem: string): AppConfigState => ({ mode: DEFAULT_MODE, file, problem });

  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      return fallback(`The file can't be read: ${(error as Error).message}`);
    }
    try {
      await mkdir(path.dirname(file), { recursive: true });
      const content = `${JSON.stringify({ mode: DEFAULT_MODE }, null, 2)}\n`;
      await writeFile(file, content, { flag: 'wx' });
      return { mode: DEFAULT_MODE, file };
    } catch (writeError) {
      return fallback(`The file can't be created: ${(writeError as Error).message}`);
    }
  }

  let json: unknown;
  try {
    // Some Windows editors add a byte order mark, which JSON.parse rejects.
    json = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return fallback('The file is not valid JSON.');
  }

  const result = configSchema.safeParse(json);
  return result.success ? { ...result.data, file } : fallback(z.prettifyError(result.error));
}
