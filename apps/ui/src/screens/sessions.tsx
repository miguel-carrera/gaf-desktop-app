import { QueryView } from '@/components/common';
import { SessionList, SessionStarter, SessionView } from '@/components/sessions';
import { useSessions } from '@/queries';

export function SessionsScreen({
  workspaceId,
  sessionId,
  onOpenSession,
  onOpenTask,
}: {
  workspaceId: string;
  sessionId: string | undefined;
  onOpenSession: (sessionId: string | undefined) => void;
  onOpenTask: (taskId: string) => void;
}) {
  const query = useSessions(workspaceId);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">Sessions</h1>
        <p className="text-muted-foreground text-sm">
          Claude asks you before it changes files or runs commands that aren’t read-only. It can’t
          change the code in Production. To work on one task, open it from Tasks and select Work
          with Claude.
        </p>
      </header>
      {sessionId ? (
        <SessionView
          key={sessionId}
          id={sessionId}
          onBack={() => onOpenSession(undefined)}
          onOpenTask={onOpenTask}
        />
      ) : (
        <>
          <SessionStarter limits={query.data?.limits ?? []} onStarted={onOpenSession} />
          <QueryView query={query} loading="Reading sessions…" failed="The sessions can’t be shown">
            {({ sessions }) => <SessionList sessions={sessions} showTask onOpen={onOpenSession} />}
          </QueryView>
        </>
      )}
    </div>
  );
}
