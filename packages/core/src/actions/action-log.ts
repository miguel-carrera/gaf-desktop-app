import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { ActionRecord } from '../adapter/types';
import { readText } from '../base/files';

const MAX_SHOWN = 500;

const entrySchema = z.object({
  brainPath: z.string(),
  id: z.string(),
  title: z.string(),
  startedAt: z.string(),
  command: z.string(),
  payload: z.string().optional(),
  exitCode: z.number().optional(),
  output: z.string(),
  succeeded: z.boolean(),
});

/** Remembers every script that the app ran. One JSON object per line; lines are only added. */
export class ActionLog {
  constructor(private readonly file: string) {}

  async add(brainPath: string, record: ActionRecord): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    await appendFile(this.file, `${JSON.stringify({ brainPath, ...record })}\n`);
  }

  /** The newest actions in one Brain, newest first. */
  async list(brainPath: string): Promise<ActionRecord[]> {
    const lines = ((await readText(this.file)) ?? '').split('\n').filter(Boolean);
    return lines
      .flatMap((line) => {
        try {
          const { brainPath: owner, ...record } = entrySchema.parse(JSON.parse(line));
          return owner === brainPath ? [record] : [];
        } catch {
          // A line that was cut off, for example by a crash, doesn't hide the others.
          return [];
        }
      })
      .reverse()
      .slice(0, MAX_SHOWN);
  }
}
