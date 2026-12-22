import { z } from 'zod';

/** What a definition must say before the user can approve it. Everything else is optional. */
const REQUIRED: [key: string, label: string][] = [
  ['OWNER', 'Owner'],
  ['COMPLEXITY_TIER', 'Complexity'],
  ['BUSINESS_GOAL', 'Goal'],
  ['SUCCESS_METRIC', 'Success measure'],
  ['STORAGE_ID', 'Data source'],
  ['ENTITY', 'Data source'],
  ['REQUIRED_FIELDS', 'Required fields'],
  ['TRIGGER', 'Trigger'],
  ['LOGIC_STEPS', 'Steps'],
  ['HARD_CONSTRAINTS', 'Constraints'],
  ['DESTINATION_STORAGE_ID', 'Output destination'],
  ['DESTINATION_ENTITY', 'Output destination'],
  ['OUTPUT_FORMAT', 'Output format'],
];
/** Their real values can be in brackets, so only the template's own examples count as empty. */
const CAN_HAVE_BRACKETS = new Set(['REQUIRED_FIELDS', 'OUTPUT_FORMAT']);

/** The text of each "- **KEY**:" item, with the lines below it. The first one of a key wins. */
function readBlocks(markdown: string): Map<string, string[]> {
  const blocks = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const line of markdown.split(/\r?\n/)) {
    const item = /^\s*-\s*\*\*([A-Z_]+)\*\*:(.*)$/.exec(line);
    if (item?.[1]) {
      current = [item[2] ?? ''];
      if (!blocks.has(item[1])) blocks.set(item[1], current);
    } else if (/^(#{1,6}\s|---+\s*$)/.test(line)) {
      current = undefined;
    } else {
      current?.push(line);
    }
  }
  return blocks;
}

/** Labels of the required parts that are empty, still to do, or unchanged from the template. */
export function findMissingParts(markdown: string): string[] {
  const blocks = readBlocks(markdown);
  const isMissing = (key: string) => {
    const lines = (blocks.get(key) ?? [])
      .map((line) => line.replace(/^\s*([-*]|\d+\.)?\s*/, '').trim())
      .filter(Boolean);
    return (
      lines.length === 0 ||
      lines.some(
        (line) =>
          /\b(TODO|TBD)\b/.test(line) ||
          /\[(e\.g\.|\[?field_1\])/.test(line) ||
          (!CAN_HAVE_BRACKETS.has(key) && /^\[.*\]$/.test(line)),
      )
    );
  };
  return [...new Set(REQUIRED.filter(([key]) => isMissing(key)).map(([, label]) => label))];
}

export const tierSchema = z.enum(['SIMPLE', 'MID_COMPLEX', 'COMPLEX'], 'Choose a complexity.');
export const triggerSchema = z.enum(['MANUAL', 'SCHEDULE', 'EVENT'], 'Choose a trigger.');

/** Definitions often say 1.0 where the catalog says 1.0.0. */
export const fullVersion = (version: string): string =>
  /^\d+\.\d+$/.test(version) ? `${version}.0` : version;

/** The scripts change the status in the definition, which isn't a change of what the task does. */
export const withoutStatus = (definition: string): string =>
  definition.replace(/^(-\s*\*\*STATUS\*\*:|STATUS:).*$/m, '').replaceAll('\r\n', '\n');
