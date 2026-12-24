import type { DataPlaces, NewTask } from '@gaf/console-core/ipc';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Plus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { fieldClass, QueryView } from '@/components/common';
import { firstFolder, FolderPicker } from '@/components/folder-picker';
import { ClaudeSetup } from '@/components/sessions';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useClaude, useNewTaskFiles } from '@/queries';

/** "Relatório de Vendas" becomes "relatorio-de-vendas". */
const toId = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const fileName = (file: string) => file.split(/[\\/]/).pop();

/** Lets the user add examples of what the task reads, if the workspace says where they belong. */
function InputFiles({
  places,
  files,
  onChange,
  folder,
  onFolderChange,
}: {
  places: DataPlaces;
  files: string[];
  onChange: (files: string[]) => void;
  folder: string | undefined;
  onFolderChange: (folder: string | undefined) => void;
}) {
  const choose = useMutation({
    mutationFn: () => window.gaf.chooseFiles(),
    onSuccess: (chosen) => onChange([...new Set([...files, ...chosen])]),
  });
  const isDefined = Array.isArray(places.patterns);
  return (
    <div role="group" aria-label="Input files" className="space-y-1">
      <p className="font-medium">Input files (optional)</p>
      <p className="text-muted-foreground">
        {isDefined
          ? 'If the task reads files from this computer, add an example. The app copies it to the ' +
            'task’s input folder in Test, and Claude can read it. Use sample data if the real ' +
            'data is sensitive.'
          : 'This workspace doesn’t define a folder for input files. If the task reads files from ' +
            'this computer, tell Claude where they belong. You can add them later, in the Files ' +
            'tab of the task.'}
      </p>
      {isDefined && (
        <>
          <ul>
            {files.map((file) => (
              <li key={file} className="flex items-center gap-1">
                <span className="min-w-0 break-all">{fileName(file)}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${fileName(file)}`}
                  onClick={() => onChange(files.filter((other) => other !== file))}
                >
                  <X aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
          {files.length > 0 && (
            <FolderPicker places={places} value={folder} onChange={onFolderChange} canCreate />
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => choose.mutate()}>
            <Plus aria-hidden />
            Add files
          </Button>
        </>
      )}
    </div>
  );
}

/** Claude creates the task from what the user already has, such as a message from its owner. */
export function NewTaskScreen({
  onBack,
  onStarted,
}: {
  onBack: () => void;
  onStarted: (sessionId: string) => void;
}) {
  const claude = useClaude();
  const [name, setName] = useState('');
  const [chosenId, setChosenId] = useState<string>();
  const [request, setRequest] = useState('');
  const [files, setFiles] = useState<string[]>([]);
  const [choice, setChoice] = useState<{ id: string; folder: string | undefined }>();
  const id = chosenId ?? toId(name);
  const { data: places, isPlaceholderData } = useNewTaskFiles(id);
  // The folder can contain the ID, so a choice only counts for the ID it was made for.
  const folder = choice?.id === id ? choice.folder : places && firstFolder(places);
  const create = useMutation({
    mutationFn: (task: NewTask) => window.gaf.createTask(task),
    onSuccess: (sessionId) => {
      if (sessionId) onStarted(sessionId);
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate({
      id,
      name,
      request,
      ...(files.length > 0 && { files, ...(folder && { filesFolder: folder }) }),
    });
  };
  const field = cn(fieldClass, 'block w-full px-3');

  return (
    <div className="max-w-xl space-y-4">
      <Button variant="ghost" size="sm" className="-ml-3" onClick={onBack}>
        <ArrowLeft aria-hidden />
        Back
      </Button>
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">New task</h1>
        <p className="text-muted-foreground text-sm">
          Claude reads the text, writes the task’s definition as a draft, and asks you about
          anything that is missing. You review and approve the definition before anything is built.
        </p>
      </header>
      <QueryView
        query={claude}
        loading="Looking for Claude Code…"
        failed="Claude Code can’t be checked"
      >
        {(info) =>
          info.payment ? (
            <form onSubmit={submit} className="space-y-4 text-sm">
              <label className="block space-y-1">
                <span className="font-medium">Name</span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="For example: Daily Sales Summary"
                  className={field}
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Task ID</span>
                <input
                  value={id}
                  onChange={(event) => setChosenId(event.target.value)}
                  placeholder="Also the folder name. For example: daily-sales-summary"
                  className={field}
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">What the task owner told you</span>
                <textarea
                  rows={12}
                  value={request}
                  onChange={(event) => setRequest(event.target.value)}
                  placeholder="Paste the message or notes here, in any form"
                  className="border-input focus-visible:ring-ring block w-full rounded-md border bg-transparent px-3 py-2 outline-none focus-visible:ring-2"
                />
              </label>
              {places && (
                <InputFiles
                  key={id}
                  places={places}
                  files={files}
                  onChange={setFiles}
                  folder={folder}
                  onFolderChange={(next) => setChoice({ id, folder: next })}
                />
              )}
              {create.error && (
                <p role="alert" className="text-destructive whitespace-pre-line">
                  {errorText(create.error)}
                </p>
              )}
              <Button
                type="submit"
                disabled={create.isPending || (files.length > 0 && isPlaceholderData)}
              >
                {create.isPending ? 'Starting…' : 'Create with Claude'}
              </Button>
            </form>
          ) : (
            <ClaudeSetup claude={info} limits={[]} />
          )
        }
      </QueryView>
    </div>
  );
}
