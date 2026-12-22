import { isBeingUpdated, IssueList, QueryView } from '@/components/common';
import { LIFECYCLE, statusLabel } from '@/lib/format';
import { useTasks } from '@/queries';

export function LifecycleScreen({
  workspaceId,
  onOpenTask,
}: {
  workspaceId: string;
  onOpenTask: (taskId: string) => void;
}) {
  const query = useTasks(workspaceId);
  return (
    <QueryView query={query} loading="Reading tasks…" failed="The tasks can’t be shown">
      {({ tasks }) => {
        const byStatus = Map.groupBy(
          tasks.toSorted((a, b) => a.name.localeCompare(b.name)),
          (task) => task.status,
        );
        // A status that the framework doesn't know still gets a column, so no task is hidden.
        const statuses = new Set([...LIFECYCLE, ...byStatus.keys()]);
        return (
          <div className="space-y-4">
            <h1 className="text-xl font-semibold">Lifecycle</h1>
            <div className="grid grid-cols-3 gap-3">
              {[...statuses].map((status) => {
                const column = byStatus.get(status) ?? [];
                return (
                  <section
                    key={status}
                    aria-label={statusLabel(status)}
                    className="bg-muted/60 min-h-28 rounded-lg p-3"
                  >
                    <h2 className="text-sm font-medium">
                      {statusLabel(status)}{' '}
                      <span className="text-muted-foreground font-normal">{column.length}</span>
                    </h2>
                    <ul className="mt-2 space-y-2">
                      {column.map((task) => (
                        <li key={task.id}>
                          <button
                            type="button"
                            onClick={() => onOpenTask(task.id)}
                            className="bg-background hover:border-ring focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-left text-sm outline-none focus-visible:ring-2"
                          >
                            {task.name}
                            <span className="text-muted-foreground block text-xs">
                              {task.owner}
                            </span>
                            {isBeingUpdated(task) && (
                              <span className="text-production block text-xs">
                                Update of version {task.production?.version} in production
                              </span>
                            )}
                            <IssueList issues={task.issues} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          </div>
        );
      }}
    </QueryView>
  );
}
