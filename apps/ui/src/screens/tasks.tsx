import type { AppMode, RunRecord, TaskList, TaskSummary } from '@gaf/console-core/ipc';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import {
  Empty,
  IssueList,
  LifecycleBadge,
  QueryView,
  RunStatusLabel,
  SearchField,
  SelectField,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { fullTime, LIFECYCLE, successRate, timeAgo, valueLabel } from '@/lib/format';
import { useTasks } from '@/queries';

function LastRun({ run, now }: { run: RunRecord | undefined; now: number }) {
  if (!run) return <span className="text-muted-foreground">No runs yet</span>;
  return (
    <>
      <RunStatusLabel status={run.status} />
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
  onOpen,
}: {
  task: TaskSummary;
  now: number;
  showEnvironment: boolean;
  explainIssues: boolean;
  onOpen: () => void;
}) {
  const details = [
    task.owner,
    task.trigger && valueLabel(task.trigger),
    showEnvironment && valueLabel(task.environment),
  ];
  return (
    <tr className="border-t align-top">
      <td className="py-3 pr-4">
        <button
          type="button"
          onClick={onOpen}
          className="focus-visible:ring-ring rounded-sm text-left font-medium outline-none hover:underline focus-visible:ring-2"
        >
          {task.name}
        </button>
        <p className="text-muted-foreground text-xs">{details.filter(Boolean).join(' · ')}</p>
        <IssueList issues={task.issues} explain={explainIssues} />
      </td>
      <td className="py-3 pr-4">
        <LifecycleBadge status={task.status} />
      </td>
      <td className="py-3 pr-4">
        <LastRun run={task.lastRun} now={now} />
      </td>
      <td className="py-3 tabular-nums">{successRate(task.runCounts) ?? '–'}</td>
    </tr>
  );
}

function TaskTable({
  list,
  now,
  isDeveloper,
  onOpenTask,
  onRegister,
}: {
  list: TaskList;
  now: number;
  isDeveloper: boolean;
  onOpenTask: (taskId: string) => void;
  onRegister: () => void;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [onlyIssues, setOnlyIssues] = useState(false);

  // Read-only users only use automations, so they don't see unfinished work.
  const tasks = list.tasks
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
        <SearchField label="Search tasks" value={search} onChange={setSearch} />
        <SelectField
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'All statuses' },
            ...statuses.map((value) => ({ value, label: valueLabel(value) })),
          ]}
        />
        {isDeveloper && (
          <Button variant="outline" onClick={onRegister}>
            Register a task
          </Button>
        )}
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

      {list.issues.length > 0 && (
        <details className="text-warning rounded-md border px-3 py-2 text-sm">
          <summary>Some files in this workspace can’t be read</summary>
          <ul className="text-muted-foreground mt-2 space-y-1 text-xs break-words">
            {list.issues.map((issue, index) => (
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
                now={now}
                showEnvironment={isDeveloper}
                explainIssues={filterIssues}
                onOpen={() => onOpenTask(task.id)}
              />
            ))}
          </tbody>
        </table>
      ) : (
        <Empty>
          {tasks.length > 0
            ? 'No tasks match your filters.'
            : isDeveloper
              ? 'This workspace has no tasks.'
              : 'This workspace has no tasks in production.'}
        </Empty>
      )}
    </div>
  );
}

export function TasksScreen({
  workspaceId,
  mode,
  onOpenTask,
  onRegister,
}: {
  workspaceId: string;
  mode: AppMode;
  onOpenTask: (taskId: string) => void;
  onRegister: () => void;
}) {
  const query = useTasks(workspaceId);
  return (
    <QueryView query={query} loading="Reading tasks…" failed="The tasks can’t be shown">
      {(list) => (
        <TaskTable
          list={list}
          now={query.dataUpdatedAt}
          isDeveloper={mode === 'developer'}
          onOpenTask={onOpenTask}
          onRegister={onRegister}
        />
      )}
    </QueryView>
  );
}
