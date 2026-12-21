import { ActionOutput } from '@/components/actions';
import { Empty, ExpandIcon, Facts, QueryView } from '@/components/common';
import { fullTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useActions } from '@/queries';

export function ActionsScreen({ workspaceId }: { workspaceId: string }) {
  const query = useActions(workspaceId);
  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">Changes</h1>
        <p className="text-muted-foreground text-sm">
          Every change that this app made to the workspace, on this computer.
        </p>
      </header>
      <QueryView query={query} loading="Reading changes…" failed="The changes can’t be shown">
        {(actions) =>
          actions.length === 0 ? (
            <Empty>No changes have been made from this app yet.</Empty>
          ) : (
            <ul>
              {actions.map((action) => (
                <li key={action.id} className="border-t first:border-t-0">
                  <details className="group">
                    <summary className="hover:bg-accent/50 focus-visible:ring-ring grid cursor-pointer grid-cols-[11rem_minmax(0,1fr)_6rem_1rem] items-start gap-4 py-2.5 text-sm outline-none focus-visible:ring-2">
                      <span className="text-muted-foreground">{fullTime(action.startedAt)}</span>
                      <span className="break-words">{action.title}</span>
                      <span className={cn(action.succeeded ? 'text-success' : 'text-destructive')}>
                        {action.succeeded ? 'Done' : 'Failed'}
                      </span>
                      <ExpandIcon />
                    </summary>
                    <div className="space-y-3 pb-4">
                      <Facts
                        items={[
                          ['Command', <code className="text-xs">{action.command}</code>],
                          [
                            'payload.json',
                            action.payload && (
                              <pre className="text-xs whitespace-pre-wrap">{action.payload}</pre>
                            ),
                          ],
                          ['Exit code', action.exitCode?.toString() ?? 'None'],
                        ]}
                      />
                      <ActionOutput output={action.output} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </div>
  );
}
