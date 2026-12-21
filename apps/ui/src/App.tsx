import type { AppMode } from '@gaf/console-core/ipc';
import { Activity, useState, type ReactNode } from 'react';
import { Sidebar, type View } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/format';
import { useConfig, useWorkspaceChanges, useWorkspaces } from '@/queries';
import { LifecycleScreen } from '@/screens/lifecycle';
import { RegistryScreen } from '@/screens/registry';
import { RunsScreen } from '@/screens/runs';
import { TaskDetailScreen } from '@/screens/task-detail';
import { TasksScreen } from '@/screens/tasks';
import { WorkspacesScreen } from '@/screens/workspaces';

/** Keeps a screen's filters and scroll position while another screen is shown. */
function Screen({ visible, children }: { visible: boolean; children: ReactNode }) {
  return (
    <Activity mode={visible ? 'visible' : 'hidden'}>
      <div className="h-full overflow-y-auto p-6">{children}</div>
    </Activity>
  );
}

function WorkspaceScreens({
  workspaceId,
  mode,
  view,
  taskId,
  onOpenTask,
}: {
  workspaceId: string;
  mode: AppMode;
  view: View;
  taskId: string | undefined;
  onOpenTask: (taskId: string | undefined) => void;
}) {
  const shared = { workspaceId, mode, onOpenTask };
  const isVisible = (target: View) => view === target && taskId === undefined;
  return (
    <>
      <Screen visible={isVisible('tasks')}>
        <TasksScreen {...shared} />
      </Screen>
      <Screen visible={isVisible('runs')}>
        <RunsScreen {...shared} />
      </Screen>
      {mode === 'developer' && (
        <>
          <Screen visible={isVisible('lifecycle')}>
            <LifecycleScreen workspaceId={workspaceId} onOpenTask={onOpenTask} />
          </Screen>
          <Screen visible={isVisible('registry')}>
            <RegistryScreen workspaceId={workspaceId} />
          </Screen>
        </>
      )}
      {taskId !== undefined && (
        <Screen key={taskId} visible>
          <TaskDetailScreen
            workspaceId={workspaceId}
            taskId={taskId}
            mode={mode}
            onBack={() => onOpenTask(undefined)}
          />
        </Screen>
      )}
    </>
  );
}

export function App() {
  const config = useConfig();
  const workspaces = useWorkspaces();
  const [view, setView] = useState<View>('tasks');
  // A task opens on top of the current screen, so Back returns to where the user was.
  const [taskId, setTaskId] = useState<string>();
  useWorkspaceChanges();

  const navigate = (target: View) => {
    setView(target);
    setTaskId(undefined);
  };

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
      {active && <Sidebar workspace={active} mode={mode} view={view} onNavigate={navigate} />}
      <main className="flex min-w-0 flex-1 flex-col">
        {problem && (
          <p
            role="alert"
            className="text-destructive border-b px-6 py-3 text-sm whitespace-pre-line"
          >
            The config file has a problem, so the app is using read-only mode.{'\n'}
            {problem}
          </p>
        )}
        <div className="min-h-0 flex-1">
          {active && (
            <WorkspaceScreens
              key={active.id}
              workspaceId={active.id}
              mode={mode}
              view={view}
              taskId={taskId}
              onOpenTask={setTaskId}
            />
          )}
          {(!active || view === 'workspaces') && (
            <Screen visible>
              <WorkspacesScreen
                state={workspaces.data}
                config={config.data}
                onOpened={() => navigate('tasks')}
              />
            </Screen>
          )}
        </div>
      </main>
    </div>
  );
}
