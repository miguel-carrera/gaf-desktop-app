import type { AppMode, RunRecord, TaskSummary } from '@gaf/console-core/ipc';
import { Check, CircleHelp, TriangleAlert, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  errorText,
  fullTime,
  ISSUE_LABELS,
  LIFECYCLE,
  RUN_STATUS_LABELS,
  successRate,
  timeAgo,
  valueLabel,
} from '@/lib/format';
import { cn } from '@/lib/utils';
import { useTasks } from '@/queries';

const RUN_STATUS_STYLES = {
  success: { Icon: Check, color: 'text-success' },
  failed: { Icon: X, color: 'text-destructive' },
  unconfirmed: { Icon: CircleHelp, color: 'text-warning' },
  'possibly-interrupted': { Icon: TriangleAlert, color: 'text-warning' },
};

const fieldClass =
  'border-input bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm outline-none focus-visible:ring-2';

function LastRun({ run, now }: { run: RunRecord | undefined; now: number }) {
  if (!run) return <span className="text-muted-foreground">No runs yet</span>;
  const { Icon, color } = RUN_STATUS_STYLES[run.status];
  return (
    <>
      <span className={cn('flex items-center gap-1.5', color)}>
        <Icon aria-hidden className="size-4 shrink-0" />
        {RUN_STATUS_LABELS[run.status]}
      </span>
      <time
        dateTime={run.startedAt}
        title={fullTime(run.startedAt)}
        className="text-muted-foreground text-xs"
      >
        {timeAgo(run.startedAt, now)}
      </time>
    </>
  );
}

function TaskRow({
  task,
  now,
  showEnvironment,
  explainIssues,
}: {
  task: TaskSummary;
  now: number;
  showEnvironment: boolean;
  explainIssues: boolean;
}) {
  const details = [
    task.owner,
    task.trigger && valueLabel(task.trigger),
    showEnvironment && valueLabel(task.environment),
  ];
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4">
        <p className="font-medium">{task.name}</p>
        <p className="text-muted-foreground text-xs">{details.filter(Boolean).join(' · ')}</p>
        {task.issues.map((issue, index) => (
          <div key={index} className="mt-1 text-xs">
            <p className="text-warning flex items-center gap-1.5">
              <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
              {ISSUE_LABELS[issue.code]}
            </p>
            {explainIssues && (
              <p className="text-muted-foreground mt-0.5 break-words">{issue.message}</p>
            )}
          </div>
        ))}
      </td>
      <td className="py-3 pr-4">
        <span className="bg-secondary rounded-md px-2 py-0.5 text-xs whitespace-nowrap">
          {valueLabel(task.status)}
        </span>
      </td>
      <td className="py-3 pr-4">
        <LastRun run={task.lastRun} now={now} />
      </td>
      <td className="py-3 tabular-nums">{successRate(task.runCounts) ?? '–'}</td>
    </tr>
  );
}

export function TasksScreen({ workspaceId, mode }: { workspaceId: string; mode: AppMode }) {
  const query = useTasks(workspaceId);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [onlyIssues, setOnlyIssues] = useState(false);

  if (query.isPending) return <p role="status">Reading tasks…</p>;
  // Data from before a failed reload would look current, so the error replaces it.
  if (query.isError) {
    return (
      <div role="alert" className="space-y-3 text-sm">
        <p className="font-medium">The tasks can’t be shown</p>
        <p className="whitespace-pre-line">{errorText(query.error)}</p>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const isDeveloper = mode === 'developer';
  // Read-only users only use automations, so they don't see unfinished work.
  const tasks = query.data.tasks
    .filter((task) => isDeveloper || task.environment === 'production')
    .sort((a, b) => a.name.localeCompare(b.name));
  const statuses = [...new Set([...LIFECYCLE, ...tasks.map((task) => task.status)])].filter(
    (value) => value === status || tasks.some((task) => task.status === value),
  );
  const withIssues = tasks.filter((task) => task.issues.length > 0).length;
  // If the last problem is fixed while the filter is on, show every task again.
  const filterIssues = onlyIssues && withIssues > 0;
  const words = search.trim().toLowerCase();
  const shown = tasks.filter(
    (task) =>
      (!status || task.status === status) &&
      (!filterIssues || task.issues.length > 0) &&
      [task.name, task.id, task.owner].some((text) => text.toLowerCase().includes(words)),
  );

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold">Tasks</h1>
        <input
          type="search"
          aria-label="Search tasks"
          placeholder="Search tasks"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className={cn(fieldClass, 'w-52')}
        />
        <select
          aria-label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className={fieldClass}
        >
          <option value="">All statuses</option>
          {statuses.map((value) => (
            <option key={value} value={value}>
              {valueLabel(value)}
            </option>
          ))}
        </select>
      </header>

      {withIssues > 0 && (
        <div className="bg-warning/10 text-warning flex items-center gap-2 rounded-md px-3 py-1.5 text-sm">
          <TriangleAlert aria-hidden className="size-4 shrink-0" />
          <span className="mr-auto">
            {withIssues === 1 ? '1 task needs attention' : `${withIssues} tasks need attention`}
          </span>
          <Button variant="ghost" size="sm" onClick={() => setOnlyIssues(!filterIssues)}>
            {filterIssues ? 'Show all tasks' : 'Show details'}
          </Button>
        </div>
      )}

      {query.data.issues.length > 0 && (
        <details className="text-warning rounded-md border px-3 py-2 text-sm">
          <summary>Some files in this workspace can’t be read</summary>
          <ul className="text-muted-foreground mt-2 space-y-1 text-xs break-words">
            {query.data.issues.map((issue, index) => (
              <li key={index}>
                {issue.message}
                {issue.file && ` (${issue.file})`}
              </li>
            ))}
          </ul>
        </details>
      )}

      {shown.length > 0 ? (
        <table className="w-full table-fixed text-left text-sm">
          <thead className="text-muted-foreground text-xs">
            <tr>
              <th className="pb-2 font-normal">Task</th>
              <th className="w-36 pb-2 font-normal">Status</th>
              <th className="w-44 pb-2 font-normal">Last run</th>
              <th className="w-24 pb-2 font-normal">Success rate</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                now={query.dataUpdatedAt}
                showEnvironment={isDeveloper}
                explainIssues={filterIssues}
              />
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-muted-foreground py-8 text-center text-sm">
          {tasks.length > 0
            ? 'No tasks match your filters.'
            : isDeveloper
              ? 'This workspace has no tasks.'
              : 'This workspace has no tasks in production.'}
        </p>
      )}
    </div>
  );
}
