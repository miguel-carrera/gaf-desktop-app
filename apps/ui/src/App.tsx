import { useState } from 'react';
import { Sidebar, type View } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/format';
import { useConfig, useWorkspaceChanges, useWorkspaces } from '@/queries';
import { TasksScreen } from '@/screens/tasks';
import { WorkspacesScreen } from '@/screens/workspaces';

export function App() {
  const config = useConfig();
  const workspaces = useWorkspaces();
  const [view, setView] = useState<View>('tasks');
  useWorkspaceChanges();

  const error = config.error ?? workspaces.error;
  if (error) {
    return (
      <main
        role="alert"
        className="flex h-screen flex-col items-center justify-center gap-3 text-sm"
      >
        <p>The app didn’t respond: {errorText(error)}</p>
        <Button
          variant="outline"
          onClick={() => {
            void config.refetch();
            void workspaces.refetch();
          }}
        >
          Try again
        </Button>
      </main>
    );
  }
  if (!config.data || !workspaces.data) return <p role="status">Starting…</p>;

  const { mode, problem } = config.data;
  const active = workspaces.data.workspaces.find(
    ({ id }) => id === workspaces.data.activeWorkspaceId,
  );

  return (
    <div className="flex h-screen">
      {active && <Sidebar workspace={active} mode={mode} view={view} onNavigate={setView} />}
      <main className="min-w-0 flex-1 space-y-4 overflow-y-auto p-6">
        {problem && (
          <p
            role="alert"
            className="text-destructive rounded-md border px-3 py-2 text-sm whitespace-pre-line"
          >
            The config file has a problem, so the app is using read-only mode.{'\n'}
            {problem}
          </p>
        )}
        {active && view === 'tasks' ? (
          <TasksScreen key={active.id} workspaceId={active.id} mode={mode} />
        ) : (
          <WorkspacesScreen
            state={workspaces.data}
            config={config.data}
            onOpened={() => setView('tasks')}
          />
        )}
      </main>
    </div>
  );
}
