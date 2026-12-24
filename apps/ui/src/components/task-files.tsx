import type { DataPlaces, Environment } from '@gaf/console-core/ipc';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, Plus } from 'lucide-react';
import { useState } from 'react';
import { EnvironmentLabel, QueryView } from '@/components/common';
import { firstFolder, FolderPicker } from '@/components/folder-picker';
import { Button } from '@/components/ui/button';
import { errorText, fileSize, fullTime } from '@/lib/format';
import { useTaskFiles } from '@/queries';

type Kind = 'input' | 'output';

function Files({ places, folder }: { places: DataPlaces; folder: string | undefined }) {
  if (!folder) return null;
  const found = places.folders.find(({ path }) => path === folder);
  if (!found?.files.length) return <p className="text-muted-foreground">No files.</p>;
  return (
    <>
      <ul className="space-y-1">
        {found.files.map((file) => (
          <li key={file.name} className="flex gap-4">
            <span className="mr-auto min-w-0 break-all">{file.name}</span>
            <span className="text-muted-foreground shrink-0 text-xs">
              {fileSize(file.size)}, {fullTime(file.changedAt)}
            </span>
          </li>
        ))}
      </ul>
      {found.hiddenFiles > 0 && (
        <p className="text-muted-foreground">
          {found.hiddenFiles} more. Open the folder to see them all.
        </p>
      )}
    </>
  );
}

function Side({
  kind,
  environment,
  places,
  isShared,
  onOpen,
  onAdd,
}: {
  kind: Kind;
  environment: Environment;
  places: DataPlaces;
  /** Whether Test and Production use the same folders. */
  isShared: boolean;
  onOpen: (folder: string) => void;
  onAdd?: (folder: string) => void;
}) {
  const label = kind === 'input' ? 'Input' : 'Output';
  const [chosen, setChosen] = useState<string>();
  const [isChoosing, setIsChoosing] = useState(false);
  const folder = isChoosing ? chosen : firstFolder(places);
  const isDefined = Array.isArray(places.patterns);
  const isEmpty = !onAdd && isDefined && places.folders.length === 0;
  return (
    <section
      aria-label={`${label} files in ${environment === 'production' ? 'Production' : 'Test'}`}
      className="space-y-2 p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto font-medium">{label}</h3>
        {isDefined && onAdd && (
          <Button
            variant="outline"
            size="sm"
            disabled={!folder}
            onClick={() => folder && onAdd(folder)}
          >
            <Plus aria-hidden />
            Add files
          </Button>
        )}
        {isDefined && !isEmpty && (
          <Button
            variant="ghost"
            size="sm"
            disabled={!folder}
            onClick={() => folder && onOpen(folder)}
          >
            <FolderOpen aria-hidden />
            Open folder
          </Button>
        )}
      </div>
      {!places.patterns && (
        <p className="text-muted-foreground">
          The folder isn’t defined, in the task’s manifest or in the workspace’s configuration.
        </p>
      )}
      {places.patterns === 'none' && (
        <p className="text-muted-foreground">This task has no {kind} files on this computer.</p>
      )}
      {isEmpty && (
        <p className="text-muted-foreground break-all">
          No folders yet: {[places.patterns].flat().join(', ')}
        </p>
      )}
      {isDefined && !isEmpty && (
        <>
          <FolderPicker
            places={places}
            value={folder}
            canCreate={onAdd !== undefined}
            onChange={(next) => {
              setIsChoosing(true);
              setChosen(next);
            }}
          />
          {isShared && (
            <p className="text-muted-foreground text-xs">Test and Production share this folder.</p>
          )}
          <Files places={places} folder={folder} />
        </>
      )}
    </section>
  );
}

/** The files that a task reads and writes on this computer. Read-only users see production. */
export function TaskFiles({
  workspaceId,
  taskId,
  isDeveloper,
}: {
  workspaceId: string;
  taskId: string;
  isDeveloper: boolean;
}) {
  const query = useTaskFiles(workspaceId, taskId);
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: async (act: () => Promise<unknown>) => {
      await act();
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['files', workspaceId, taskId] }),
  });
  const environments: Environment[] = isDeveloper ? ['test', 'production'] : ['production'];
  return (
    <QueryView query={query} loading="Reading files…" failed="The files can’t be shown">
      {(data) => {
        const side = (environment: Environment, kind: Kind) => (
          <Side
            kind={kind}
            environment={environment}
            places={data[environment][kind]}
            isShared={
              isDeveloper &&
              JSON.stringify(data.test[kind].patterns) ===
                JSON.stringify(data.production[kind].patterns)
            }
            onOpen={(folder) =>
              action.mutate(() => window.gaf.openFilesFolder(taskId, environment, kind, folder))
            }
            {...(kind === 'input' && {
              onAdd: (folder: string) =>
                action.mutate(() => window.gaf.addFiles(taskId, environment, folder)),
            })}
          />
        );
        return (
          <div className="max-w-3xl space-y-4 text-sm">
            <p className="text-muted-foreground">
              For tasks that read or write files on this computer. Add files copies them here, and
              the originals stay where they are.
              {isDeveloper &&
                ' Claude can read the files in Test, so use sample data if the real data is sensitive. A deploy doesn’t copy files to production.'}
            </p>
            {action.error && (
              <p role="alert" className="text-destructive">
                {errorText(action.error)}
              </p>
            )}
            {environments.map((environment) => (
              <div key={environment} className="rounded-lg border">
                <h2 className="border-b px-4 py-2 font-medium">
                  <EnvironmentLabel environment={environment} />
                </h2>
                {side(environment, 'input')}
                <div className="border-t" />
                {side(environment, 'output')}
              </div>
            ))}
          </div>
        );
      }}
    </QueryView>
  );
}
