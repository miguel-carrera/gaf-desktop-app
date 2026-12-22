import type { RunRecord } from '@gaf/console-core/ipc';
import { useEffect, useRef, useState } from 'react';
import { Empty, EnvironmentLabel, ExpandIcon, Facts, RunStatusLabel } from '@/components/common';
import { Button } from '@/components/ui/button';
import { RunControls } from '@/components/run-controls';
import { clockTime, dayLabel, duration, fullTime } from '@/lib/format';

const PAGE = 100;

type OpenTask = (taskId: string, runId?: string) => void;

const EXPLANATIONS: Partial<Record<RunRecord['status'], string>> = {
  unconfirmed: 'The run hasn’t recorded a result. It may still be running, or it may have stopped.',
  'possibly-interrupted':
    'The run started more than 24 hours ago and never recorded a result, so it probably stopped.',
};

function explanation(run: RunRecord): string | undefined {
  if (run.status !== 'interrupted') return EXPLANATIONS[run.status];
  return run.stoppedByUser
    ? 'You stopped this run before it finished.'
    : 'The task ended without recording a result.';
}

function RunRow({
  run,
  initiallyOpen,
  showEnvironment,
  onOpenTask,
}: {
  run: RunRecord;
  initiallyOpen: boolean;
  showEnvironment: boolean;
  onOpenTask: OpenTask | undefined;
}) {
  const [isOpen, setIsOpen] = useState(initiallyOpen);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (initiallyOpen) row.current?.scrollIntoView({ block: 'nearest' });
  }, [initiallyOpen]);

  const parameters = run.parameters
    ?.map(({ label, value, text }) => `${label}: ${text ?? value}`)
    .join(', ');

  return (
    <li ref={row} className="border-t">
      <details
        className="group"
        open={isOpen}
        onToggle={(event) => setIsOpen(event.currentTarget.open)}
      >
        <summary className="hover:bg-accent/50 focus-visible:ring-ring grid cursor-pointer grid-cols-[4rem_minmax(0,1fr)_11rem_6rem_1rem] items-start gap-3 py-2.5 text-sm outline-none focus-visible:ring-2">
          <span className="tabular-nums">{clockTime(run.startedAt)}</span>
          <span className="min-w-0">
            {onOpenTask && <span className="block">{run.taskName}</span>}
            {showEnvironment && (
              <span className="text-muted-foreground block text-xs">
                <EnvironmentLabel environment={run.environment} />
              </span>
            )}
            {parameters && (
              <span className="text-muted-foreground block truncate text-xs">{parameters}</span>
            )}
            {run.errorMessage && (
              <span className="text-muted-foreground block truncate text-xs">
                {run.errorMessage}
              </span>
            )}
          </span>
          <RunStatusLabel status={run.status} />
          <span className="text-muted-foreground text-xs leading-5">
            {run.durationMs !== undefined
              ? duration(run.durationMs)
              : run.status === 'running'
                ? 'In progress'
                : 'No end time'}
          </span>
          <ExpandIcon />
        </summary>
        <div className="space-y-3 pb-4 pl-[4.75rem]">
          {explanation(run) && <p className="text-sm">{explanation(run)}</p>}
          {isOpen && run.consoleRunId && <RunControls run={run} runId={run.consoleRunId} />}
          <Facts
            items={[
              ['Error', run.errorMessage],
              [
                'Parameters',
                parameters &&
                  run.parameters?.map(({ name, label, value, text }) => (
                    <p key={name} className="break-words">
                      {label}: {text ?? value}
                    </p>
                  )),
              ],
              ['Started', fullTime(run.startedAt)],
              ['Ended', run.endedAt && fullTime(run.endedAt)],
              ['Environment', <EnvironmentLabel environment={run.environment} />],
              ['Started by', run.agentId],
              ['Log file', run.file && <span className="text-xs break-all">{run.file}</span>],
            ]}
          />
          {onOpenTask && (
            <Button variant="outline" size="sm" onClick={() => onOpenTask(run.taskId, run.id)}>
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
  openRunId,
  onOpenTask,
}: {
  runs: RunRecord[];
  now: number;
  empty: string;
  showEnvironment: boolean;
  /** Set when the list covers several tasks: shows task names and a way to open them. */
  onOpenTask?: OpenTask;
  /** The run to show expanded. */
  openRunId?: string | undefined;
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
                // A run that is chosen after it was listed is shown again, now expanded.
                key={run.id === openRunId ? `open/${run.id}` : run.id}
                run={run}
                initiallyOpen={run.id === openRunId}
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
