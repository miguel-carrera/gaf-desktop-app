import type {
  AppConfigState,
  NewWorkspace,
  Workspace,
  WorkspaceState,
} from '@gaf/console-core/ipc';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/format';
import { useAppInfo, useChooseNode, useNode, useWorkspaceAction } from '@/queries';

function FolderField({
  label,
  hint,
  value,
  onChoose,
}: {
  label: string;
  hint: string;
  value: string;
  onChoose: (folder: string) => void;
}) {
  const choose = async () => {
    const folder = await window.gaf.chooseFolder();
    if (folder) onChoose(folder);
  };
  return (
    <div role="group" aria-label={label} className="space-y-1">
      <p className="text-sm font-medium">{label}</p>
      <p className="text-muted-foreground text-xs">{hint}</p>
      <div className="flex items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={() => void choose()}>
          Choose folder
        </Button>
        <span className="text-muted-foreground min-w-0 text-xs break-all">
          {value || 'No folder chosen'}
        </span>
      </div>
    </div>
  );
}

function NameField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">Name</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="My company"
        className="border-input focus-visible:ring-ring block h-9 w-full rounded-md border bg-transparent px-3 outline-none focus-visible:ring-2"
      />
    </label>
  );
}

function AddWorkspace({ onOpened }: { onOpened: () => void }) {
  const [name, setName] = useState('');
  const [brainPath, setBrainPath] = useState('');
  const [libraryPath, setLibraryPath] = useState('');
  const [incomplete, setIncomplete] = useState(false);
  const add = useWorkspaceAction((workspace: Omit<Workspace, 'id'>) =>
    window.gaf.addWorkspace(workspace),
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const workspace = { name: name.trim(), brainPath, libraryPath };
    const complete = Object.values(workspace).every(Boolean);
    setIncomplete(!complete);
    if (complete) add.mutate(workspace, { onSuccess: onOpened });
  };
  const problem = incomplete
    ? 'Enter a name and choose both folders.'
    : add.error && errorText(add.error);

  return (
    <form onSubmit={submit} className="space-y-5 rounded-lg border p-5">
      <h2 className="font-medium">Add a workspace</h2>
      <NameField value={name} onChange={setName} />
      <FolderField
        label="Core knowledge folder"
        hint="Usually named gaf-core-knowledge."
        value={brainPath}
        onChoose={setBrainPath}
      />
      <FolderField
        label="Automations library folder"
        hint="Usually named gaf-automations-library."
        value={libraryPath}
        onChoose={setLibraryPath}
      />
      {problem && (
        <p role="alert" className="text-destructive text-sm whitespace-pre-line">
          {problem}
        </p>
      )}
      <Button type="submit" disabled={add.isPending}>
        Add workspace
      </Button>
    </form>
  );
}

function CreateWorkspace({ onOpened }: { onOpened: () => void }) {
  const [name, setName] = useState('');
  const [parentPath, setParentPath] = useState('');
  const [incomplete, setIncomplete] = useState(false);
  const create = useWorkspaceAction((workspace: NewWorkspace) =>
    window.gaf.createWorkspace(workspace),
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const complete = Boolean(name.trim() && parentPath);
    setIncomplete(!complete);
    if (complete) create.mutate({ name: name.trim(), parentPath }, { onSuccess: onOpened });
  };
  const problem = incomplete
    ? 'Enter a name and choose where to create the workspace.'
    : create.error && errorText(create.error);

  return (
    <form onSubmit={submit} className="space-y-5 rounded-lg border p-5">
      <div className="space-y-1">
        <h2 className="font-medium">Create a workspace</h2>
        <p className="text-muted-foreground text-sm">
          For a new project. The app downloads the latest version of the framework from GitHub.
        </p>
      </div>
      <NameField value={name} onChange={setName} />
      <FolderField
        label="Where to create it"
        hint="The app creates a new folder here, named after the workspace."
        value={parentPath}
        onChoose={setParentPath}
      />
      {problem && (
        <p role="alert" className="text-destructive text-sm whitespace-pre-line">
          {problem}
        </p>
      )}
      <Button type="submit" disabled={create.isPending}>
        {create.isPending ? 'Creating workspace…' : 'Create workspace'}
      </Button>
    </form>
  );
}

/** Shows the Node that runs tasks, and helps if there is none. */
function NodeSettings() {
  const node = useNode();
  const choose = useChooseNode();
  if (!node.data) return null;
  const { path, version, supported, problem } = node.data;
  return (
    <section aria-label="Node" className="space-y-2 rounded-lg border p-5 text-sm">
      <h2 className="font-medium">Node</h2>
      <p className="text-muted-foreground">
        {supported
          ? `Tasks run with Node ${version}, found at `
          : 'Tasks need Node to run. Install it from nodejs.org, then restart this app. If it’s already installed, choose its program file.'}
        {supported && <span className="break-all">{path}</span>}
      </p>
      {(choose.error || problem) && (
        <p role="alert" className="text-destructive">
          {choose.error ? errorText(choose.error) : problem}
        </p>
      )}
      <Button variant="outline" size="sm" onClick={() => choose.mutate()}>
        Choose another Node
      </Button>
    </section>
  );
}

export function WorkspacesScreen({
  state,
  config,
  onOpened,
}: {
  state: WorkspaceState;
  config: AppConfigState;
  onOpened: () => void;
}) {
  const appInfo = useAppInfo();
  const activate = useWorkspaceAction((id: string) => window.gaf.activateWorkspace(id));
  const remove = useWorkspaceAction((id: string) => window.gaf.removeWorkspace(id));
  const error = activate.error ?? remove.error;
  const isEmpty = state.workspaces.length === 0;
  const [isCreating, setIsCreating] = useState(false);

  return (
    <div className="mx-auto w-full max-w-xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">
          {isEmpty ? 'Welcome to GAF Console' : 'Workspaces'}
        </h1>
        <p className="text-muted-foreground text-sm">
          A workspace is the pair of folders that holds your automations. The app doesn’t move or
          copy them.
        </p>
      </header>

      {!isEmpty && (
        <section className="space-y-2">
          <ul className="divide-y rounded-lg border">
            {state.workspaces.map(({ id, name, libraryPath }) => (
              <li key={id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{name}</p>
                  <p className="text-muted-foreground text-xs break-all">{libraryPath}</p>
                </div>
                {id === state.activeWorkspaceId ? (
                  <span className="text-muted-foreground text-sm">Currently open</span>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Open ${name}`}
                    onClick={() => activate.mutate(id, { onSuccess: onOpened })}
                  >
                    Open
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${name} from the list`}
                  onClick={() => remove.mutate(id)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground text-xs">
            Removing a workspace only takes it off this list. Its files stay where they are.
          </p>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {errorText(error)}
            </p>
          )}
        </section>
      )}

      {config.mode === 'developer' && (
        <div role="group" aria-label="New or existing workspace" className="flex gap-2">
          {[false, true].map((isNew) => (
            <Button
              key={String(isNew)}
              variant={isNew === isCreating ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={isNew === isCreating}
              onClick={() => setIsCreating(isNew)}
            >
              {isNew ? 'Create a new one' : 'Add an existing one'}
            </Button>
          ))}
        </div>
      )}
      {isCreating ? <CreateWorkspace onOpened={onOpened} /> : <AddWorkspace onOpened={onOpened} />}
      <NodeSettings />

      <footer className="text-muted-foreground space-y-1 text-xs">
        <p>
          {config.mode === 'developer' ? 'Developer mode' : 'Read-only mode'}, set in{' '}
          <span className="break-all">{config.file}</span>
        </p>
        {appInfo.data && <p>Version {appInfo.data.appVersion}</p>}
      </footer>
    </div>
  );
}
