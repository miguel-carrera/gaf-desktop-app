import type { DataPlaces } from '@gaf/console-core/ipc';
import { useId, useState } from 'react';
import { fieldClass } from '@/components/common';
import { valueLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

const PLACEHOLDER = /\{([a-z][a-z0-9_]*)\}/g;

const placeholdersOf = (pattern: string) => [
  ...new Set([...pattern.matchAll(PLACEHOLDER)].map(([, name = '']) => name)),
];

/** The folder to start with, unless the user has to choose, for example a client. */
export const firstFolder = ({ patterns, folders }: DataPlaces): string | undefined =>
  Array.isArray(patterns) && patterns.length === 1 && !patterns[0]?.includes('{')
    ? patterns[0]
    : folders.length === 1
      ? folders[0]?.path
      : undefined;

/** Chooses one of a task's folders, or a new one for a value such as another client. */
export function FolderPicker({
  places,
  value,
  onChange,
  canCreate,
}: {
  places: DataPlaces;
  /** Missing until the choice is complete. */
  value: string | undefined;
  onChange: (folder: string | undefined) => void;
  canCreate: boolean;
}) {
  const id = useId();
  const templates =
    canCreate && Array.isArray(places.patterns)
      ? places.patterns.filter((pattern) => pattern.includes('{'))
      : [];
  const paths = places.folders.map(({ path }) => path);
  const [chosen, setChosen] = useState<string>();
  const [values, setValues] = useState<Record<string, string>>({});
  // With nothing else to choose, the user only enters the values.
  const template =
    paths.length === 0 && templates.length === 1
      ? templates[0]
      : templates.find((pattern) => pattern === chosen);

  const enter = (pattern: string, entered: Record<string, string>) => {
    setValues(entered);
    const isComplete = placeholdersOf(pattern).every((name) => entered[name]?.trim());
    onChange(
      isComplete
        ? pattern.replace(PLACEHOLDER, (_, name: string) => entered[name]?.trim() ?? '')
        : undefined,
    );
  };

  if (paths.length + templates.length === 1 && !template) {
    return <p className="text-muted-foreground text-xs break-all">{paths[0]}</p>;
  }
  return (
    <div className="space-y-2">
      {paths.length + templates.length > 1 && (
        <select
          aria-label="Folder"
          required
          value={template ?? value ?? ''}
          onChange={({ target }) => {
            setChosen(target.value);
            if (templates.includes(target.value)) enter(target.value, {});
            else onChange(target.value);
          }}
          className={cn(fieldClass, 'block w-full')}
        >
          {!template && !value && <option value="">Choose a folder…</option>}
          {paths.map((path) => (
            <option key={path}>{path}</option>
          ))}
          {templates.map((pattern) => (
            <option key={pattern} value={pattern}>
              New: {pattern}
            </option>
          ))}
        </select>
      )}
      {template && (
        <>
          <p className="text-muted-foreground text-xs break-all">{value ?? template}</p>
          {placeholdersOf(template).map((name) => (
            <div key={name} className="space-y-1">
              <label htmlFor={`${id}-${name}`} className="font-medium">
                {valueLabel(name)}
              </label>
              <input
                id={`${id}-${name}`}
                required
                value={values[name] ?? ''}
                onChange={({ target }) => enter(template, { ...values, [name]: target.value })}
                className={cn(fieldClass, 'block w-full max-w-72 px-3')}
              />
            </div>
          ))}
        </>
      )}
    </div>
  );
}
