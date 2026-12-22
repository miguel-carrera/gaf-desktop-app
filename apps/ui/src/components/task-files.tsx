import type { DataFolder, Environment } from '@gaf/console-core/ipc';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, Plus } from 'lucide-react';
import { EnvironmentLabel, QueryView } from '@/components/common';
import { Button } from '@/components/ui/button';
import { errorText, fileSize, fullTime } from '@/lib/format';
import { useTaskFiles } from '@/queries';

function Folder({
  label,
  environment,
  folder: { path, files },
  onOpen,
  onAdd,
}: {
  label: string;
  environment: Environment;
  folder: DataFolder;
  onOpen: () => void;
  onAdd?: () => void;
}) {
  const name = `${label} files in ${environment === 'production' ? 'Production' : 'Test'}`;
  return (
    <section aria-label={name} className="space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h3 className="font-medium">{label}</h3>
          <p className="text-muted-foreground text-xs break-all">{path}</p>
        </div>
        {onAdd && (
          <Button variant="outline" size="sm" onClick={onAdd}>
            <Plus aria-hidden />
            Add files
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onOpen}>
          <FolderOpen aria-hidden />
          Open folder
        </Button>
      </div>
      {files.length === 0 ? (
        <p className="text-muted-foreground">No files.</p>
      ) : (
        <ul className="space-y-1">
          {files.map((file) => (
            <li key={file.name} className="flex gap-4">
              <span className="mr-auto min-w-0 break-all">{file.name}</span>
              <span className="text-muted-foreground shrink-0 text-xs">
                {fileSize(file.size)}, {fullTime(file.changedAt)}
              </span>
            </li>
          ))}
        </ul>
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
      {(data) => (
        <div className="max-w-3xl space-y-4 text-sm">
          <p className="text-muted-foreground">
            For tasks that read or write files on this computer. Add files copies them here, and the
            originals stay where they are.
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
              <Folder
                label="Input"
                environment={environment}
                folder={data[environment].input}
                onAdd={() => action.mutate(() => window.gaf.addFiles(taskId, environment))}
                onOpen={() =>
                  action.mutate(() => window.gaf.openFilesFolder(taskId, environment, 'input'))
                }
              />
              <div className="border-t" />
              <Folder
                label="Output"
                environment={environment}
                folder={data[environment].output}
                onOpen={() =>
                  action.mutate(() => window.gaf.openFilesFolder(taskId, environment, 'output'))
                }
              />
            </div>
          ))}
        </div>
      )}
    </QueryView>
  );
}
