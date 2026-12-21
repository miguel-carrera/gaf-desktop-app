import type { AppMode, RunStatus } from '@gaf/console-core/ipc';
import { useState } from 'react';
import { QueryView, SelectField } from '@/components/common';
import { RunList } from '@/components/run-list';
import { RUN_STATUS_LABELS } from '@/lib/format';
import { useRuns } from '@/queries';

export function RunsScreen({
  workspaceId,
  mode,
  onOpenTask,
}: {
  workspaceId: string;
  mode: AppMode;
  onOpenTask: (taskId: string, runId?: string) => void;
}) {
  const isDeveloper = mode === 'developer';
  const query = useRuns(workspaceId, isDeveloper ? {} : { environment: 'production' });
  const [taskId, setTaskId] = useState('');
  const [status, setStatus] = useState('');
  const [environment, setEnvironment] = useState('');

  return (
    <QueryView query={query} loading="Reading runs…" failed="The runs can’t be shown">
      {(runs) => {
        // Runs are newest first, so each task keeps its latest name.
        const names = new Map<string, string>();
        for (const run of runs) if (!names.has(run.taskId)) names.set(run.taskId, run.taskName);
        const shown = runs.filter(
          (run) =>
            (!taskId || run.taskId === taskId) &&
            (!status || run.status === status) &&
            (!environment || run.environment === environment),
        );
        return (
          <div className="space-y-4">
            <header className="flex flex-wrap items-center gap-2">
              <h1 className="mr-auto text-xl font-semibold">Runs</h1>
              <SelectField
                label="Task"
                value={taskId}
                onChange={setTaskId}
                options={[
                  { value: '', label: 'All tasks' },
                  ...[...names]
                    .map(([value, label]) => ({ value, label }))
                    .sort((a, b) => a.label.localeCompare(b.label)),
                ]}
              />
              <SelectField
                label="Result"
                value={status}
                onChange={setStatus}
                options={[
                  { value: '', label: 'All results' },
                  ...(Object.keys(RUN_STATUS_LABELS) as RunStatus[]).map((value) => ({
                    value,
                    label: RUN_STATUS_LABELS[value],
                  })),
                ]}
              />
              {isDeveloper && (
                <SelectField
                  label="Environment"
                  value={environment}
                  onChange={setEnvironment}
                  options={[
                    { value: '', label: 'Test and production' },
                    { value: 'test', label: 'Test' },
                    { value: 'production', label: 'Production' },
                  ]}
                />
              )}
            </header>
            <RunList
              // Changing a filter starts again from the newest runs.
              key={`${taskId}/${status}/${environment}`}
              runs={shown}
              now={query.dataUpdatedAt}
              empty={runs.length > 0 ? 'No runs match your filters.' : 'No task has run yet.'}
              showEnvironment={isDeveloper}
              onOpenTask={onOpenTask}
            />
          </div>
        );
      }}
    </QueryView>
  );
}
