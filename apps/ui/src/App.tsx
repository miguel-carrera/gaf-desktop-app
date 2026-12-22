import type { AppMode, RunLink, TaskSummary } from '@gaf/console-core/ipc';
import { Activity, useEffect, useState, type ReactNode } from 'react';
import { Sidebar, type View } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/format';
import { useConfig, useSessionChanges, useWorkspaceChanges, useWorkspaces } from '@/queries';
import { ActionsScreen } from '@/screens/actions';
import { LifecycleScreen } from '@/screens/lifecycle';
import { NewTaskScreen } from '@/screens/new-task';
import { RegisterTaskScreen } from '@/screens/register-task';
import { RegistryScreen } from '@/screens/registry';
import { RunsScreen } from '@/screens/runs';
import { SessionsScreen } from '@/screens/sessions';
import { TaskDetailScreen } from '@/screens/task-detail';
import { TasksScreen } from '@/screens/tasks';
import { ToolsScreen } from '@/screens/tools';
import { WorkspacesScreen } from '@/screens/workspaces';

/** The task on screen, and the run to show first if the user came from one. */
type OpenTask = Pick<RunLink, 'taskId'> & Partial<RunLink>;

/** The form on screen: for a new task, or to register one that already has a folder. */
type Registering = 'new-task' | TaskSummary;

/** Reads the run that a notification opened this window for. */
function initialTask(): OpenTask | undefined {
  const link = new URLSearchParams(window.location.hash.slice(1));
  const taskId = link.get('taskId');
  const runId = link.get('runId');
  return taskId && runId ? { taskId, runId } : undefined;
}

/** Reads the session that a notification opened this window for. */
function initialSession(): string | undefined {
  return new URLSearchParams(window.location.hash.slice(1)).get('sessionId') ?? undefined;
}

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
  task,
  registering,
  onOpenTask,
  onCloseTask,
  onRegister,
  sessionId,
  onOpenSession,
  onShowSession,
}: {
  workspaceId: string;
  mode: AppMode;
  view: View;
  task: OpenTask | undefined;
  registering: Registering | undefined;
  onOpenTask: (taskId: string, runId?: string) => void;
  onCloseTask: () => void;
  onRegister: (registering: Registering | undefined) => void;
  sessionId: string | undefined;
  onOpenSession: (sessionId: string | undefined) => void;
  /** Opens a session from another screen. */
  onShowSession: (sessionId: string) => void;
}) {
  const shared = { workspaceId, mode, onOpenTask };
  const isVisible = (target: View) => view === target && !task && !registering;
  return (
    <>
      <Screen visible={isVisible('tasks')}>
        <TasksScreen {...shared} onNewTask={() => onRegister('new-task')} />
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
          <Screen visible={isVisible('actions')}>
            <ActionsScreen workspaceId={workspaceId} />
          </Screen>
          <Screen visible={isVisible('sessions')}>
            <SessionsScreen
              workspaceId={workspaceId}
              sessionId={sessionId}
              onOpenSession={onOpenSession}
              onOpenTask={onOpenTask}
            />
          </Screen>
          <Screen visible={isVisible('tools')}>
            <ToolsScreen workspaceId={workspaceId} />
          </Screen>
        </>
      )}
      {registering && (
        <Screen visible>
          {registering === 'new-task' ? (
            <NewTaskScreen onBack={() => onRegister(undefined)} onStarted={onShowSession} />
          ) : (
            <RegisterTaskScreen
              task={registering}
              onBack={() => onRegister(undefined)}
              onRegistered={onOpenTask}
            />
          )}
        </Screen>
      )}
      {task && (
        <Screen key={`${task.taskId}/${task.runId}`} visible={!registering}>
          <TaskDetailScreen
            workspaceId={workspaceId}
            taskId={task.taskId}
            runId={task.runId}
            mode={mode}
            onBack={onCloseTask}
            onRegister={onRegister}
          />
        </Screen>
      )}
    </>
  );
}

export function App() {
  const config = useConfig();
  const workspaces = useWorkspaces();
  const [view, setView] = useState<View>(() => (initialSession() ? 'sessions' : 'tasks'));
  const [sessionId, setSessionId] = useState(initialSession);
  // A task opens on top of the current screen, so Back returns to where the user was.
  const [task, setTask] = useState(initialTask);
  useWorkspaceChanges();
  useSessionChanges();
  const [registering, setRegistering] = useState<Registering>();
  const openTask = (link: OpenTask) => {
    setRegistering(undefined);
    setTask(link);
  };
  useEffect(
    () =>
      window.gaf.onOpenRun((link) => {
        setRegistering(undefined);
        setTask(link);
      }),
    [],
  );

  const showSession = (id: string) => {
    setView('sessions');
    setRegistering(undefined);
    setTask(undefined);
    setSessionId(id);
  };
  useEffect(() => window.gaf.onOpenSession(showSession), []);

  const navigate = (target: View) => {
    setView(target);
    setRegistering(undefined);
    setTask(undefined);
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
              task={task}
              registering={registering}
              onRegister={setRegistering}
              onOpenTask={(taskId, runId) => openTask({ taskId, ...(runId && { runId }) })}
              onCloseTask={() => setTask(undefined)}
              sessionId={sessionId}
              onOpenSession={setSessionId}
              onShowSession={showSession}
            />
          )}
          {(!active || (view === 'workspaces' && !task && !registering)) && (
            <Screen visible>
              <WorkspacesScreen
                state={workspaces.data}
                config={config.data}
                onOpened={() => {
                  setSessionId(undefined);
                  navigate('tasks');
                }}
              />
            </Screen>
          )}
        </div>
      </main>
    </div>
  );
}
