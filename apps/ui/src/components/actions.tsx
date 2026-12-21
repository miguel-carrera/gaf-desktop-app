import type { ActionRecord, SharedLibrary, VersionBump } from '@gaf/console-core/ipc';
import { useState } from 'react';
import { SelectField } from '@/components/common';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/format';
import { useAction } from '@/queries';

/** The result of the last action: nothing yet, a refusal, or what the script printed. */
export function ActionOutcome({
  action,
}: {
  action: { data: ActionRecord | null | undefined; error: Error | null };
}) {
  if (action.error) {
    return (
      <p role="alert" className="text-destructive text-sm whitespace-pre-line">
        {errorText(action.error)}
      </p>
    );
  }
  const record = action.data;
  if (!record) return null;
  if (record.succeeded) {
    return (
      <p role="status" className="text-success text-sm">
        Done: {record.title}
      </p>
    );
  }
  return (
    <div role="alert" className="space-y-2 text-sm">
      <p className="text-destructive">This didn’t work: {record.title}</p>
      <ActionOutput output={record.output} />
    </div>
  );
}

export function ActionOutput({ output }: { output: string }) {
  return (
    <pre
      aria-label="Script output"
      className="bg-muted max-h-72 overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap"
    >
      {output || 'The script printed nothing.'}
    </pre>
  );
}

/** Publishes a shared library's development folder as a new version. */
export function PublishLibrary({ library }: { library: SharedLibrary }) {
  const { category, name, versions } = library;
  const isFirst = versions.length === 0;
  // The script counts from 0.0.0, so a major change makes the first version 1.0.0.
  const [chosen, setBump] = useState<VersionBump>();
  const bump = chosen ?? (isFirst ? 'major' : 'patch');
  const publish = useAction((input: VersionBump) =>
    window.gaf.publishLibrary(category, name, input),
  );
  return (
    <div role="group" aria-label={`${category}/${name}`} className="space-y-1.5">
      <div className="flex items-center gap-2 text-sm">
        <span className="mr-auto min-w-0">
          <span className="block break-words">
            {category}/{name}
          </span>
          <span className="text-muted-foreground block text-xs">
            {versions.length > 0 ? `Published: ${versions.join(', ')}` : 'Never published'}
          </span>
        </span>
        {library.hasDevelopmentFolder ? (
          <>
            <SelectField
              label="Kind of change"
              value={bump}
              onChange={(value) => setBump(value as VersionBump)}
              options={[
                { value: 'patch', label: 'Fix (patch)' },
                { value: 'minor', label: 'New feature (minor)' },
                { value: 'major', label: isFirst ? 'First version (1.0.0)' : 'Breaking (major)' },
              ]}
            />
            <Button
              variant="outline"
              disabled={publish.isPending}
              onClick={() => publish.mutate(bump)}
            >
              Publish
            </Button>
          </>
        ) : (
          <span className="text-muted-foreground text-xs">No development folder</span>
        )}
      </div>
      <ActionOutcome action={publish} />
    </div>
  );
}
