import type { AppMode, Environment, TaskDetail } from '@gaf/console-core/ipc';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Play } from 'lucide-react';
import { useState } from 'react';
import {
  Empty,
  Facts,
  IssueList,
  LifecycleBadge,
  QueryView,
  RunStatusLabel,
  SelectField,
} from '@/components/common';
import { Markdown } from '@/components/markdown';
import { RunList } from '@/components/run-list';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { errorText, fullTime, successRate, valueLabel } from '@/lib/format';
import { useRuns, useTask } from '@/queries';

/** The catalog can hold a time, a plain date, or other text. Only a time needs formatting. */
const registrationDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value)) ? fullTime(value) : value;

function Overview({ task, isDeveloper }: { task: TaskDetail; isDeveloper: boolean }) {
  const { manifest, lastRun } = task;
  return (
    <div className="space-y-6">
      <Facts
        items={[
          ['Goal', task.businessGoal],
          ['Success measure', task.successMetric],
          ['Owner', task.owner],
          ['Trigger', task.trigger && valueLabel(task.trigger)],
          ['Effort by hand', manifest?.effortTime],
          [
            'Last run',
            lastRun && (
              <span className="flex flex-wrap gap-x-3">
                <RunStatusLabel status={lastRun.status} />
                {fullTime(lastRun.startedAt)}
              </span>
            ),
          ],
          ['Success rate', successRate(task.runCounts)],
        ]}
      />
      <details open={isDeveloper} className="rounded-lg border p-4">
        <summary className="cursor-pointer text-sm font-medium">Technical details</summary>
        <div className="pt-4">
          <Facts
            items={[
              ['Task ID', task.id],
              ['Version', task.version],
              ['Environment', valueLabel(task.environment)],
              ['Complexity', task.complexityTier && valueLabel(task.complexityTier)],
              ['Registered', task.registeredAt && registrationDate(task.registeredAt)],
              ['Folder', <span className="break-all">{task.folder}</span>],
              [
                'Data used',
                manifest?.storageDependencies.map(({ storageId, entities, access }, index) => (
                  <p key={index}>
                    {entities.join(', ')} in {storageId} ({access.join(', ')})
                  </p>
                )),
              ],
              [
                'Shared libraries',
                manifest?.sharedDependencies.map(({ folder }) => <p key={folder}>{folder}</p>),
              ],
              [
                'If it fails',
                manifest &&
                  Object.entries(manifest.failureProtocol).map(([when, action]) => (
                    <p key={when}>
                      {valueLabel(when)}: {action}
                    </p>
                  )),
              ],
              ['Files', task.files.map((file) => <p key={file}>{file}</p>)],
            ]}
          />
        </div>
      </details>
    </div>
  );
}

function Documentation({ task }: { task: TaskDetail }) {
  const documents = [
    { id: 'guide', label: 'Guide', content: task.automationDoc },
    { id: 'definition', label: 'Definition', content: task.definition },
    { id: 'manifest', label: 'Manifest', content: task.manifestText },
  ].filter(({ content }) => content !== undefined);
  if (documents.length === 0) return <Empty>This task has no documents.</Empty>;

  return (
    <Tabs defaultValue={documents[0]?.id}>
      <TabsList aria-label="Documents" className="border-b-0">
        {documents.map(({ id, label }) => (
          <TabsTrigger key={id} value={id}>
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      {documents.map(({ id, content = '' }) => (
        <TabsContent key={id} value={id} className="max-w-3xl">
          {id === 'manifest' ? (
            <pre className="bg-muted overflow-x-auto rounded-md p-4 text-xs">{content}</pre>
          ) : (
            <Markdown content={content} />
          )}
        </TabsContent>
      ))}
    </Tabs>
  );
}

function RunHistory({
  workspaceId,
  taskId,
  isDeveloper,
  openRunId,
}: {
  openRunId: string | undefined;
  workspaceId: string;
  taskId: string;
  isDeveloper: boolean;
}) {
  const query = useRuns(workspaceId, {
    taskId,
    ...(!isDeveloper && { environment: 'production' as const }),
  });
  return (
    <QueryView query={query} loading="Reading runs…" failed="The runs can’t be shown">
      {(runs) => (
        <RunList
          runs={runs}
          now={query.dataUpdatedAt}
          empty="This task hasn’t run yet."
          showEnvironment={isDeveloper}
          openRunId={openRunId}
        />
      )}
    </QueryView>
  );
}

function RunButton({
  task,
  isDeveloper,
  onStarted,
}: {
  task: TaskDetail;
  isDeveloper: boolean;
  onStarted: (runId: string) => void;
}) {
  const environments = task.runnableIn.filter(
    (environment) => isDeveloper || environment === 'production',
  );
  const [chosen, setChosen] = useState<Environment>(task.environment);
  const environment = environments.includes(chosen) ? chosen : environments[0];
  const start = useMutation({
    mutationFn: (target: Environment) => window.gaf.startRun(task.id, target),
    onSuccess: (runId) => {
      if (runId) onStarted(runId);
    },
  });
  if (!environment) return null;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Button disabled={start.isPending} onClick={() => start.mutate(environment)}>
          <Play aria-hidden />
          {start.isPending ? 'Starting…' : 'Run now'}
        </Button>
        {environments.length > 1 && (
          <SelectField
            label="Run in"
            value={environment}
            onChange={(value) => setChosen(value as Environment)}
            options={environments.map((value) => ({ value, label: `In ${value}` }))}
          />
        )}
      </div>
      {task.trigger === 'SCHEDULE' && (
        <p className="text-muted-foreground text-xs">
          This app doesn’t run scheduled tasks automatically. You can start them here.
        </p>
      )}
      {start.error && (
        <p role="alert" className="text-destructive text-sm">
          {errorText(start.error)}
        </p>
      )}
    </div>
  );
}

export function TaskDetailScreen({
  workspaceId,
  taskId,
  mode,
  runId,
  onBack,
}: {
  workspaceId: string;
  taskId: string;
  mode: AppMode;
  /** The run to show first, if the user came here from a run. */
  runId?: string | undefined;
  onBack: () => void;
}) {
  const query = useTask(workspaceId, taskId);
  const [openRunId, setOpenRunId] = useState(runId);
  const [tab, setTab] = useState(runId ? 'runs' : 'overview');
  const isDeveloper = mode === 'developer';
  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" className="-ml-3" onClick={onBack}>
        <ArrowLeft aria-hidden />
        Back
      </Button>
      <QueryView query={query} loading="Reading the task…" failed="The task can’t be shown">
        {(task) => (
          <>
            <h1 className="flex items-center gap-3 text-xl font-semibold">
              {task.name}
              <LifecycleBadge status={task.status} />
            </h1>
            <RunButton
              task={task}
              isDeveloper={isDeveloper}
              onStarted={(started) => {
                setOpenRunId(started);
                setTab('runs');
              }}
            />
            {task.issues.length > 0 && (
              <section aria-label="Problems" className="bg-warning/10 rounded-md px-3 pt-1 pb-2">
                <IssueList issues={task.issues} explain />
              </section>
            )}
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList aria-label="Task">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="runs">Run history</TabsTrigger>
                <TabsTrigger value="documentation">Documentation</TabsTrigger>
              </TabsList>
              <TabsContent value="overview">
                <Overview task={task} isDeveloper={isDeveloper} />
              </TabsContent>
              <TabsContent value="runs">
                <RunHistory
                  workspaceId={workspaceId}
                  taskId={taskId}
                  isDeveloper={isDeveloper}
                  openRunId={openRunId}
                />
              </TabsContent>
              <TabsContent value="documentation">
                <Documentation task={task} />
              </TabsContent>
            </Tabs>
          </>
        )}
      </QueryView>
    </div>
  );
}
