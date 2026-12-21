import type { RunRecord } from '@gaf/console-core/ipc';
import { useState } from 'react';
import { Empty, ExpandIcon, Facts, RunStatusLabel } from '@/components/common';
import { Button } from '@/components/ui/button';
import { clockTime, dayLabel, duration, fullTime, valueLabel } from '@/lib/format';

const PAGE = 100;

const EXPLANATIONS: Partial<Record<RunRecord['status'], string>> = {
  unconfirmed: 'The run hasn’t recorded a result. It may still be running, or it may have stopped.',
  'possibly-interrupted':
    'The run started more than 24 hours ago and never recorded a result, so it probably stopped.',
};

function RunRow({
  run,
  showEnvironment,
  onOpenTask,
}: {
  run: RunRecord;
  showEnvironment: boolean;
  onOpenTask: ((taskId: string) => void) | undefined;
}) {
  return (
    <li className="border-t">
      <details className="group">
        <summary className="hover:bg-accent/50 focus-visible:ring-ring grid cursor-pointer grid-cols-[4rem_minmax(0,1fr)_11rem_6rem_1rem] items-start gap-3 py-2.5 text-sm outline-none focus-visible:ring-2">
          <span className="tabular-nums">{clockTime(run.startedAt)}</span>
          <span className="min-w-0">
            {onOpenTask && <span className="block">{run.taskName}</span>}
            {showEnvironment && (
              <span className="text-muted-foreground block text-xs">
                {valueLabel(run.environment)}
              </span>
            )}
            {run.errorMessage && (
              <span className="text-muted-foreground block truncate text-xs">
                {run.errorMessage}
              </span>
            )}
          </span>
          <RunStatusLabel status={run.status} />
          <span className="text-muted-foreground text-xs leading-5">
            {run.durationMs === undefined ? 'No end time' : duration(run.durationMs)}
          </span>
          <ExpandIcon />
        </summary>
        <div className="space-y-3 pb-4 pl-[4.75rem]">
          {EXPLANATIONS[run.status] && <p className="text-sm">{EXPLANATIONS[run.status]}</p>}
          <Facts
            items={[
              ['Error', run.errorMessage],
              ['Started', fullTime(run.startedAt)],
              ['Ended', run.endedAt && fullTime(run.endedAt)],
              ['Environment', valueLabel(run.environment)],
              ['Started by', run.agentId],
              ['Log file', <span className="text-xs break-all">{run.file}</span>],
            ]}
          />
          {onOpenTask && (
            <Button variant="outline" size="sm" onClick={() => onOpenTask(run.taskId)}>
              Open task
            </Button>
          )}
        </div>
      </details>
    </li>
  );
}

/** Runs grouped by day. `runs` must be sorted, newest first. */
export function RunList({
  runs,
  now,
  empty,
  showEnvironment,
  onOpenTask,
}: {
  runs: RunRecord[];
  now: number;
  empty: string;
  showEnvironment: boolean;
  /** Set when the list covers several tasks: shows task names and a way to open them. */
  onOpenTask?: (taskId: string) => void;
}) {
  const [limit, setLimit] = useState(PAGE);
  if (runs.length === 0) return <Empty>{empty}</Empty>;
  const days = Map.groupBy(runs.slice(0, limit), (run) => dayLabel(run.startedAt, now));

  return (
    <div className="space-y-5">
      {[...days].map(([day, dayRuns]) => (
        <section key={day} aria-label={day}>
          <h2 className="pb-2 text-sm font-medium">{day}</h2>
          <ul>
            {dayRuns.map((run) => (
              <RunRow
                key={run.id}
                run={run}
                showEnvironment={showEnvironment}
                onOpenTask={onOpenTask}
              />
            ))}
          </ul>
        </section>
      ))}
      {runs.length > limit && (
        <Button variant="outline" size="sm" onClick={() => setLimit(limit + PAGE)}>
          Show older runs
        </Button>
      )}
    </div>
  );
}
