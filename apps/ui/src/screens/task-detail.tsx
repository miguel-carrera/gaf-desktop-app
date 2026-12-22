import type {
  AppMode,
  Environment,
  NextStep,
  TaskDetail,
  TaskSummary,
  ValidationState,
} from '@gaf/console-core/ipc';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, MessageSquare, Play } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ActionOutcome, PublishLibrary } from '@/components/actions';
import {
  Empty,
  EnvironmentLabel,
  Facts,
  IssueList,
  QueryView,
  RunStatusLabel,
  TaskStatus,
} from '@/components/common';
import { Markdown } from '@/components/markdown';
import { RunForm } from '@/components/run-form';
import { RunList } from '@/components/run-list';
import { SessionList, SessionStarter, SessionView, type Suggestion } from '@/components/sessions';
import { TaskFiles } from '@/components/task-files';
import { Button } from '@/components/ui/button';
import { ValidationReport } from '@/components/validation';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { describeParameter } from '@/lib/parameters';
import { errorText, fullTime, successRate, valueLabel } from '@/lib/format';
import { useAction, useLibraries, useRuns, useSessions, useTask, useValidation } from '@/queries';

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
              ['Environment', <EnvironmentLabel environment={task.environment} />],
              ['Complexity', task.complexityTier && valueLabel(task.complexityTier)],
              ['Registered', task.registeredAt && registrationDate(task.registeredAt)],
              ['Folder', <span className="break-all">{task.folder}</span>],
              [
                'Parameters',
                manifest?.parameters.map((parameter) => (
                  <p key={parameter.name}>{describeParameter(parameter)}</p>
                )),
              ],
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
            ]}
          />
        </div>
      </details>
    </div>
  );
}

const isBeforeApproval = ({ status }: TaskDetail) => status === 'DRAFT' || status === 'APPROVED';

function Documentation({ task }: { task: TaskDetail }) {
  const documents = [
    { id: 'guide', label: 'Guide', content: task.automationDoc },
    { id: 'definition', label: 'Definition', content: task.definition },
    { id: 'manifest', label: 'Manifest', content: task.manifestText },
  ].filter(({ content }) => content !== undefined);
  if (documents.length === 0) return <Empty>This task has no documents.</Empty>;
  // Before development, the definition is what the user has to read and approve.
  const first = isBeforeApproval(task) && task.definition ? 'definition' : documents[0]?.id;

  return (
    <Tabs defaultValue={first}>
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

type RunValues = Record<string, string>;

/** Run now always means production, so it's only shown once the task is deployed. */
function RunButtons({
  task,
  isDeveloper,
  onStarted,
  children,
}: {
  task: TaskDetail;
  isDeveloper: boolean;
  onStarted: (runId: string) => void;
  /** More buttons for the same row. */
  children?: ReactNode;
}) {
  const start = useMutation({
    mutationFn: ({ environment, values }: { environment: Environment; values?: RunValues }) =>
      window.gaf.startRun(task.id, environment, ...(values ? [values] : [])),
    onSuccess: (runId) => {
      if (!runId) return;
      setAsking(undefined);
      onStarted(runId);
    },
  });
  const [asking, setAsking] = useState<Environment>();
  const run = (environment: Environment) => {
    start.reset();
    if (task.parameters[environment]?.length) return setAsking(environment);
    setAsking(undefined);
    start.mutate({ environment });
  };
  const canTest = isDeveloper && task.runnableIn.includes('test');
  const isDeployed = task.runnableIn.includes('production');
  const parameters = asking && task.parameters[asking];

  const button = (environment: Environment, label: string, variant?: 'outline') => (
    <Button variant={variant} disabled={start.isPending} onClick={() => run(environment)}>
      <Play aria-hidden />
      {start.isPending && start.variables.environment === environment ? 'Starting…' : label}
    </Button>
  );
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {canTest && button('test', 'Run in Test')}
        {isDeployed && button('production', 'Run now', canTest ? 'outline' : undefined)}
        {children}
      </div>
      {canTest && isDeployed && (
        <p className="text-muted-foreground text-xs">Run now uses the production version.</p>
      )}
      {(canTest || isDeployed) && task.trigger === 'SCHEDULE' && (
        <p className="text-muted-foreground text-xs">
          This app doesn’t run scheduled tasks automatically. You can start them here.
        </p>
      )}
      {asking && parameters && (
        <RunForm
          // Other fields, for example after the task changed, start with their own defaults.
          key={`${asking}/${JSON.stringify(parameters)}`}
          taskName={task.name}
          environment={asking}
          parameters={parameters}
          isStarting={start.isPending}
          onStart={(values) => start.mutate({ environment: asking, values })}
          onCancel={() => {
            start.reset();
            setAsking(undefined);
          }}
        />
      )}
      {start.error && (
        <p role="alert" className="text-destructive text-sm">
          {errorText(start.error)}
        </p>
      )}
    </div>
  );
}

const STEPS: Record<NextStep['status'], { text: string; action: string }> = {
  DRAFT: { text: 'Start an update when the task needs a change', action: 'Start an update' },
  IN_DEVELOPMENT: {
    text: 'Read the definition, then approve it',
    action: 'Approve and start development',
  },
  VALIDATED: { text: 'Read the report, then confirm it', action: 'Mark as validated' },
  ACTIVE: { text: 'Deploy the task to production', action: 'Deploy' },
  DEPRECATED: { text: 'Retire the task when it’s no longer needed', action: 'Deprecate' },
};

const VALIDATION_TEXTS: Partial<Record<ValidationState['stage'], string>> = {
  none: 'Validate the task when it’s built',
  failed: 'Fix the problems in the report, then validate again',
  outdated: 'The task changed after it was validated, so validate it again',
};

const VALIDATION_MESSAGE =
  'Validate this task. Go through the Phase 3 checklist, and show me the result and the proof of ' +
  'each check. If everything passes, ask me to mark the task as validated.';

/** Moves the task along its lifecycle. Only for developers. */
function Lifecycle({
  task,
  workspaceId,
  onRegister,
  onReadDefinition,
  onShowSession,
}: {
  task: TaskDetail;
  workspaceId: string;
  onRegister: () => void;
  onReadDefinition: () => void;
  onShowSession: (sessionId: string) => void;
}) {
  const { nextStep, otherStep, cancelUpdate, unpublishedLibraries, status } = task;
  const libraries = useLibraries(workspaceId);
  // One action for all buttons, so that only the last result is shown.
  const advance = useAction((target: NextStep['status'] | 'CANCEL_UPDATE') =>
    target === 'CANCEL_UPDATE'
      ? window.gaf.cancelUpdate(task.id)
      : window.gaf.advanceTask(task.id, target),
  );
  const validate = useMutation({
    mutationFn: () => window.gaf.startSession(VALIDATION_MESSAGE, task.id),
    onSuccess: onShowSession,
  });
  const needsValidation =
    nextStep !== undefined && (status === 'IN_DEVELOPMENT' || status === 'VALIDATED');
  const validation = useValidation(workspaceId, task.id, needsValidation);
  const unpublished = libraries.data?.filter(({ category, name }) =>
    unpublishedLibraries.includes(`${category}/${name}`),
  );
  if (task.inCatalog && !nextStep && !advance.data) return null;

  const stage = validation.data?.stage;
  // A validated task can only be deployed with a report about its current files.
  const step = status === 'VALIDATED' && stage !== 'confirmed' ? otherStep : nextStep;
  const mustValidate = needsValidation && stage !== 'passed' && stage !== 'confirmed';
  const isReady = !needsValidation || validation.data !== undefined;
  return (
    <section aria-label="Next step" className="space-y-3 rounded-lg border p-4 text-sm">
      {!task.inCatalog && (
        <div className="flex items-center gap-4">
          <p className="mr-auto">Next step: add the task to the catalog</p>
          <Button variant="outline" onClick={onRegister}>
            Register
          </Button>
        </div>
      )}
      {validation.error && (
        <p role="alert" className="text-destructive">
          {errorText(validation.error)}
        </p>
      )}
      {step && isReady && (
        <div className="flex items-center gap-4">
          <div className="mr-auto space-y-1">
            <p>
              Next step:{' '}
              {(mustValidate && stage && VALIDATION_TEXTS[stage]) || STEPS[step.status].text}
            </p>
            {step.blockedBy && <p className="text-warning">{step.blockedBy}</p>}
          </div>
          {step.status === 'IN_DEVELOPMENT' && task.definition && (
            <Button variant="ghost" onClick={onReadDefinition}>
              Read the definition
            </Button>
          )}
          {status === 'ACTIVE' && otherStep && (
            <Button
              variant="ghost"
              disabled={otherStep.blockedBy !== undefined || advance.isPending}
              onClick={() => advance.mutate(otherStep.status)}
            >
              {STEPS[otherStep.status].action}
            </Button>
          )}
          {mustValidate ? (
            <Button
              variant="outline"
              disabled={step.blockedBy !== undefined || validate.isPending}
              onClick={() => validate.mutate()}
            >
              {stage === 'none' ? 'Validate with Claude' : 'Validate again'}
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={step.blockedBy !== undefined || advance.isPending}
              onClick={() => advance.mutate(step.status)}
            >
              {STEPS[step.status].action}
            </Button>
          )}
        </div>
      )}
      {validate.error && (
        <p role="alert" className="text-destructive whitespace-pre-line">
          {errorText(validate.error)}
        </p>
      )}
      <ActionOutcome action={advance} />
      {cancelUpdate && (
        <div className="flex items-center gap-4 border-t pt-3">
          <div className="mr-auto space-y-1">
            <p>
              If the update is no longer needed, cancel it.{' '}
              {task.production?.version
                ? `Version ${task.production.version} stays in production.`
                : 'The live version stays in production.'}
            </p>
            {cancelUpdate.blockedBy && <p className="text-warning">{cancelUpdate.blockedBy}</p>}
          </div>
          <Button
            variant="ghost"
            disabled={cancelUpdate.blockedBy !== undefined || advance.isPending}
            onClick={() => advance.mutate('CANCEL_UPDATE')}
          >
            Cancel update
          </Button>
        </div>
      )}
      {needsValidation && validation.data && <ValidationReport validation={validation.data} />}
      {unpublished && unpublished.length > 0 && (
        <div className="space-y-3 border-t pt-3">
          <p className="font-medium">Shared libraries to publish</p>
          {unpublished.map((library) => (
            <PublishLibrary key={`${library.category}/${library.name}`} library={library} />
          ))}
        </div>
      )}
    </section>
  );
}

/** What the user may want from Claude, given where the task is in its lifecycle. */
function suggestionsFor({ status, lastRun }: TaskDetail): Suggestion[] {
  const review = {
    label: 'Review the task',
    message: 'What does this task do, and what is unclear or missing? Don’t change anything yet.',
  };
  switch (status) {
    case 'DRAFT':
    case 'APPROVED':
      return [
        review,
        {
          label: 'Complete the definition',
          message: 'Help me complete the task’s definition. Ask me about anything that is missing.',
        },
      ];
    case 'IN_DEVELOPMENT': {
      const hasFailed = lastRun?.status === 'failed' || lastRun?.status === 'interrupted';
      return [
        review,
        {
          label: 'Continue building',
          message:
            'Continue building this task. Ask me first about anything the definition leaves open.',
        },
        ...(hasFailed
          ? [
              {
                label: 'Fix the last failed run',
                message: `The last run failed${lastRun.errorMessage ? ` with: ${lastRun.errorMessage}` : ''}. Find out why, and suggest a fix.`,
              },
            ]
          : []),
      ];
    }
    case 'VALIDATED':
      return [
        {
          label: 'Check before deploying',
          message: 'Is this task ready to deploy? Give me a GO or NO-GO with the reasons.',
        },
      ];
    case 'ACTIVE':
      return [
        review,
        {
          label: 'Change the task',
          message: 'I want to update this task. This is what should change: ',
        },
      ];
    default:
      return [review];
  }
}

function TaskSessions({
  workspaceId,
  task,
  sessionId,
  onOpenSession: setSessionId,
}: {
  workspaceId: string;
  task: TaskDetail;
  sessionId: string | undefined;
  onOpenSession: (sessionId: string | undefined) => void;
}) {
  const query = useSessions(workspaceId);
  if (sessionId) {
    return <SessionView key={sessionId} id={sessionId} onBack={() => setSessionId(undefined)} />;
  }
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <SessionStarter
        taskId={task.id}
        suggestions={suggestionsFor(task)}
        onStarted={setSessionId}
      />
      <QueryView query={query} loading="Reading sessions…" failed="The sessions can’t be shown">
        {({ sessions }) => (
          <SessionList
            sessions={sessions.filter((session) => session.task?.id === task.id)}
            onOpen={setSessionId}
          />
        )}
      </QueryView>
    </div>
  );
}

export function TaskDetailScreen({
  workspaceId,
  taskId,
  mode,
  runId,
  onBack,
  onRegister,
}: {
  workspaceId: string;
  taskId: string;
  mode: AppMode;
  /** The run to show first, if the user came here from a run. */
  runId?: string | undefined;
  onBack: () => void;
  onRegister: (task: TaskSummary) => void;
}) {
  const query = useTask(workspaceId, taskId);
  const [openRunId, setOpenRunId] = useState(runId);
  const [tab, setTab] = useState(runId ? 'runs' : 'overview');
  // Looking for Claude Code starts programs, so it waits until the user opens the tab.
  const [hasOpenedSessions, setHasOpenedSessions] = useState(false);
  const showTab = (value: string) => {
    setTab(value);
    if (value === 'sessions') setHasOpenedSessions(true);
  };
  const [sessionId, setSessionId] = useState<string>();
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
              <TaskStatus task={task} />
            </h1>
            <RunButtons
              task={task}
              isDeveloper={isDeveloper}
              onStarted={(started) => {
                setOpenRunId(started);
                setTab('runs');
              }}
            >
              {isDeveloper && task.status !== 'DEPRECATED' && (
                <Button variant="outline" onClick={() => showTab('sessions')}>
                  <MessageSquare aria-hidden />
                  Work with Claude
                </Button>
              )}
            </RunButtons>
            {isDeveloper && (
              <Lifecycle
                task={task}
                workspaceId={workspaceId}
                onRegister={() => onRegister(task)}
                onReadDefinition={() => setTab('documentation')}
                onShowSession={(id) => {
                  setSessionId(id);
                  showTab('sessions');
                }}
              />
            )}
            {task.issues.length > 0 && (
              <section aria-label="Problems" className="bg-warning/10 rounded-md px-3 pt-1 pb-2">
                <IssueList issues={task.issues} explain />
              </section>
            )}
            <Tabs value={tab} onValueChange={showTab}>
              <TabsList aria-label="Task">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="runs">Run history</TabsTrigger>
                <TabsTrigger value="files">Files</TabsTrigger>
                <TabsTrigger value="documentation">Documentation</TabsTrigger>
                {isDeveloper && <TabsTrigger value="sessions">Sessions</TabsTrigger>}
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
              <TabsContent value="files">
                <TaskFiles workspaceId={workspaceId} taskId={taskId} isDeveloper={isDeveloper} />
              </TabsContent>
              <TabsContent value="documentation">
                <Documentation task={task} />
              </TabsContent>
              {isDeveloper && hasOpenedSessions && (
                // Kept while another tab is shown, so that an unsent message isn't lost.
                <TabsContent value="sessions" forceMount className="data-[state=inactive]:hidden">
                  <TaskSessions
                    workspaceId={workspaceId}
                    task={task}
                    sessionId={sessionId}
                    onOpenSession={setSessionId}
                  />
                </TabsContent>
              )}
            </Tabs>
          </>
        )}
      </QueryView>
    </div>
  );
}
