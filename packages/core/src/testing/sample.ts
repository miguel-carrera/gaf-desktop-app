import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SAMPLE = path.resolve(import.meta.dirname, '../../../../sample-workspace');

/** The sample's fixed "current time"; see sample-workspace/README.md. */
export const SAMPLE_NOW = Date.parse('2026-12-21T12:00:00Z');

export const sampleWorkspace = {
  brainPath: path.join(SAMPLE, 'gaf-core-knowledge'),
  libraryPath: path.join(SAMPLE, 'gaf-automations-library'),
};

/** Copies the sample, for tests that change files. */
export async function copySample() {
  const root = await mkdtemp(path.join(tmpdir(), 'gaf-sample-'));
  await cp(SAMPLE, root, { recursive: true });
  return {
    root,
    brainPath: path.join(root, 'gaf-core-knowledge'),
    libraryPath: path.join(root, 'gaf-automations-library'),
    remove: () => rm(root, { recursive: true, force: true, maxRetries: 5 }),
  };
}

/** Does what "npm install" does in the scripts folder, without a network. */
export async function installScripts(brainPath: string): Promise<void> {
  await cp(
    path.resolve(import.meta.dirname, '../../node_modules/yaml'),
    path.join(brainPath, 'scripts/node_modules/yaml'),
    { recursive: true, dereference: true },
  );
}
