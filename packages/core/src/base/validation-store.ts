import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { RunRecord } from '../adapter/types';
import type { ValidationCheck, ValidationState } from '../ipc/index';
import { withoutStatus } from './definition';
import { listFilesBelow, readText } from './files';

export const checkSchema = z.object({
  name: z.string().min(1),
  result: z.enum(['pass', 'fail', 'not-applicable']),
  evidence: z.string().min(1),
});

const recordSchema = z.object({
  checks: z.array(checkSchema),
  checkedAt: z.string(),
  /** Identifies the exact files that were checked. */
  fingerprint: z.string(),
  /** Set once the user accepted the report. */
  confirmed: z.boolean(),
});
const fileSchema = z.record(z.string(), recordSchema);

const testFolder = (libraryPath: string, taskId: string) => path.join(libraryPath, 'Test', taskId);

/** Changes when any file of the task's Test copy does, except for the status in its definition. */
async function readFingerprint(libraryPath: string, taskId: string): Promise<string> {
  const folder = testFolder(libraryPath, taskId);
  const hash = createHash('sha256');
  for (const file of await listFilesBelow(folder)) {
    const content = await readFile(path.join(folder, file));
    const isDefinition = file === 'task-definition.md';
    const checked = isDefinition ? withoutStatus(content.toString('utf8')) : content;
    hash.update(`${file}\0${checked.length}\0`).update(checked);
  }
  return hash.digest('hex');
}

/** Whether the newest Test run used the code as it is now, and how it ended. */
export async function checkTestRun(
  libraryPath: string,
  taskId: string,
  run: RunRecord | undefined,
): Promise<ValidationState['testRun']> {
  if (!run) return 'none';
  const folder = testFolder(libraryPath, taskId);
  // Documents don't change what a run does.
  const files = (await listFilesBelow(folder)).filter((file) => !file.endsWith('.md'));
  const times = await Promise.all(
    files.map((file) => stat(path.join(folder, file)).then(({ mtimeMs }) => mtimeMs)),
  );
  if (times.some((time) => time > Date.parse(run.startedAt))) return 'outdated';
  if (run.status === 'success') return 'success';
  return run.status === 'failed' || run.status === 'interrupted' ? 'failed' : 'unfinished';
}

/** Keeps the last validation report of each task, and knows whether it's still about its code. */
export class ValidationStore {
  #lastSave: Promise<void> = Promise.resolve();

  private constructor(
    private readonly file: string,
    private readonly records: z.infer<typeof fileSchema>,
  ) {}

  static async open(file: string): Promise<ValidationStore> {
    await mkdir(path.dirname(file), { recursive: true });
    let records = {};
    try {
      const content = await readText(file);
      if (content) records = fileSchema.parse(JSON.parse(content));
    } catch (error) {
      // Without them, tasks only have to be validated again.
      console.error('Reading the validation reports failed:', error);
    }
    return new ValidationStore(file, records);
  }

  async state(
    libraryPath: string,
    taskId: string,
  ): Promise<Pick<ValidationState, 'stage' | 'checks' | 'checkedAt'>> {
    const record = this.records[this.#key(libraryPath, taskId)];
    if (!record) return { stage: 'none', checks: [] };
    const { checks, checkedAt, confirmed, fingerprint } = record;
    const isCurrent = (await readFingerprint(libraryPath, taskId)) === fingerprint;
    const hasFailed = checks.some(({ result }) => result === 'fail');
    const stage = !isCurrent
      ? 'outdated'
      : hasFailed
        ? 'failed'
        : confirmed
          ? 'confirmed'
          : 'passed';
    return { stage, checks, checkedAt };
  }

  async saveReport(libraryPath: string, taskId: string, checks: ValidationCheck[]): Promise<void> {
    if (!checks.some(({ result }) => result !== 'not-applicable')) {
      throw new Error('The report needs at least one check that passed or failed.');
    }
    const fingerprint = await readFingerprint(libraryPath, taskId);
    const checkedAt = new Date().toISOString();
    this.records[this.#key(libraryPath, taskId)] = {
      checks,
      checkedAt,
      fingerprint,
      confirmed: false,
    };
    await this.#save();
  }

  /** The user accepted the report. Does nothing if it isn't about the current code. */
  async confirm(libraryPath: string, taskId: string): Promise<void> {
    const record = this.records[this.#key(libraryPath, taskId)];
    if (!record || (await this.state(libraryPath, taskId)).stage !== 'passed') return;
    record.confirmed = true;
    await this.#save();
  }

  #key(libraryPath: string, taskId: string): string {
    return JSON.stringify([libraryPath, taskId]);
  }

  #save(): Promise<void> {
    const content = JSON.stringify(this.records);
    const save = this.#lastSave.then(async () => {
      await writeFile(`${this.file}.tmp`, content);
      await rename(`${this.file}.tmp`, this.file);
    });
    this.#lastSave = save.catch(() => undefined);
    return save;
  }
}
