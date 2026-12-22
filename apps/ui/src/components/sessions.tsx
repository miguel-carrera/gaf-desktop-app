import type {
  ClaudeInfo,
  ClaudePayment,
  PermissionRequest,
  PlanLimit,
  SessionDetail,
  SessionEntry,
  SessionStatus,
  SessionSummary,
} from '@gaf/console-core/ipc';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Send, Square, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Empty, QueryView } from '@/components/common';
import { Markdown } from '@/components/markdown';
import { Button } from '@/components/ui/button';
import { errorText, fullTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { diffLines, onlyChanges } from '@/lib/diff';
import { useAppInfo, useChooseClaude, useClaude, useDefinitionChange, useSession } from '@/queries';

const STATUS_LABELS: Record<SessionStatus, string> = {
  working: 'Working',
  waiting: 'Needs your permission',
  idle: 'Finished',
  stopped: 'Stopped',
  failed: 'Failed',
};

const TOOL_LABELS = {
  running: 'In progress',
  done: 'Done',
  failed: 'Failed',
  denied: 'Not allowed',
};

export function ErrorText({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-destructive text-sm whitespace-pre-line">
      {errorText(error)}
    </p>
  );
}

export function paymentText(payment: ClaudePayment): string {
  switch (payment.kind) {
    case 'plan': {
      const plan = payment.plan && payment.plan[0]?.toUpperCase() + payment.plan.slice(1);
      return `You’re signed in with your ${plan ? `${plan} plan` : 'Claude plan'}. Sessions count toward its usage limits.`;
    }
    case 'api-key':
      return `You’re using an API key${payment.source ? ` (${payment.source})` : ''}. Sessions are billed to that key, not to a Claude plan.`;
    case 'provider':
      return `You’re using ${payment.provider}. Sessions are billed to that account.`;
    case 'unknown':
      return 'You’re signed in. The app couldn’t tell whether sessions use a plan or are billed separately.';
  }
}

export function Command({ children }: { children: string }) {
  return (
    <pre className="bg-muted overflow-x-auto rounded-md p-3 text-xs select-all">{children}</pre>
  );
}

export function SetupSteps({ claude, isWindows }: { claude: ClaudeInfo; isWindows: boolean }) {
  const terminal = isWindows ? 'PowerShell' : 'Terminal';
  if (!claude.path) {
    return (
      <>
        <p>
          Sessions use Claude Code, which you install and sign in to yourself. Open a new {terminal}{' '}
          window and run this to install it:
        </p>
        <Command>
          {isWindows
            ? 'irm https://claude.ai/install.ps1 | iex'
            : 'curl -fsSL https://claude.ai/install.sh | bash'}
        </Command>
        <p>Then open another window and sign in:</p>
        <Command>claude auth login</Command>
      </>
    );
  }
  if (!claude.supported) {
    return (
      <>
        <p>Update Claude Code by running this in a {terminal} window:</p>
        <Command>claude update</Command>
      </>
    );
  }
  return (
    <>
      <p>Claude Code is installed, but you aren’t signed in. Run this in a {terminal} window:</p>
      <Command>claude auth login</Command>
    </>
  );
}

const LIMIT_LABELS: Record<PlanLimit['period'], string> = {
  'five-hour': '5-hour limit',
  'seven-day': 'Weekly limit',
};

/** Shows which Claude Code the sessions use and who pays, or how to set it up. */
export function ClaudeSetup({ claude, limits }: { claude: ClaudeInfo; limits: PlanLimit[] }) {
  const query = useClaude();
  const choose = useChooseClaude();
  const isWindows = useAppInfo().data?.platform === 'win32';
  const { payment, problem, version, path } = claude;
  return (
    <section aria-label="Claude Code" className="space-y-3 rounded-lg border p-5 text-sm">
      <h2 className="font-medium">{payment ? `Claude Code ${version}` : 'Set up Claude Code'}</h2>
      {problem && (
        <p role="alert" className="text-destructive">
          {problem}
        </p>
      )}
      {payment ? (
        <>
          <p>{paymentText(payment)}</p>
          {payment.kind === 'plan' &&
            limits.map(({ period, usedPercent, resetsAt }) => (
              <p key={period} className="text-muted-foreground">
                {LIMIT_LABELS[period]}: {usedPercent}% used
                {resetsAt && `, resets ${fullTime(resetsAt)}`}
              </p>
            ))}
          <p className="text-muted-foreground text-xs break-all">{path}</p>
        </>
      ) : (
        <SetupSteps claude={claude} isWindows={isWindows} />
      )}
      <ErrorText error={choose.error} />
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {query.isFetching ? 'Checking…' : 'Check again'}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => choose.mutate()}>
          Choose another Claude Code
        </Button>
      </div>
    </section>
  );
}

/** A message that the user can start from. */
export interface Suggestion {
  label: string;
  message: string;
}

function Composer({
  label,
  action,
  suggestions = [],
  onSend,
}: {
  label: string;
  action: string;
  suggestions?: Suggestion[] | undefined;
  onSend: (message: string) => Promise<unknown>;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState('');
  const send = useMutation({ mutationFn: onSend, onSuccess: () => setMessage('') });
  const canSend = message.trim() !== '' && !send.isPending;
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) send.mutate(message);
      }}
    >
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {suggestions.length > 0 && (
        <div role="group" aria-label="Suggestions" className="flex flex-wrap gap-2">
          {suggestions.map((suggestion) => (
            <Button
              key={suggestion.label}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setMessage(suggestion.message);
                box.current?.focus();
              }}
            >
              {suggestion.label}
            </Button>
          ))}
        </div>
      )}
      <textarea
        ref={box}
        id={id}
        rows={3}
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
        className="border-input focus-visible:ring-ring block w-full rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-2"
      />
      <ErrorText error={send.error} />
      <Button type="submit" disabled={!canSend}>
        <Send aria-hidden />
        {send.isPending ? 'Sending…' : action}
      </Button>
    </form>
  );
}

function requestTitle({ tool, isCommand, summary }: PermissionRequest): string {
  if (summary) return summary;
  if (isCommand) return 'Claude wants to run a command';
  if (tool === 'Write') return 'Claude wants to write a file';
  if (tool === 'Edit' || tool === 'NotebookEdit') return 'Claude wants to change a file';
  if (tool === 'Read') return 'Claude wants to read a file';
  return `Claude wants to use ${tool}`;
}

function Permission({ sessionId, request }: { sessionId: string; request: PermissionRequest }) {
  const answer = useMutation({
    mutationFn: (allow: boolean) => window.gaf.answerRequest(sessionId, request.id, allow),
  });
  const isAnswered = answer.isPending || answer.isSuccess;
  const title = requestTitle(request);
  return (
    <section aria-label={title} className="border-warning space-y-3 rounded-lg border p-4 text-sm">
      <h2 className="flex items-center gap-2 font-medium">
        <TriangleAlert aria-hidden className="text-warning size-4" />
        {title}
      </h2>
      {request.reason && <p className="text-warning whitespace-pre-line">{request.reason}</p>}
      {request.file && <p className="font-mono text-xs break-all">{request.file}</p>}
      {request.details.map(({ label, text }) => (
        <div key={label} className="space-y-1">
          <p className="text-muted-foreground text-xs">{label}</p>
          <pre
            tabIndex={0}
            aria-label={label}
            className="bg-muted max-h-72 overflow-y-auto rounded-md p-3 text-xs break-words whitespace-pre-wrap"
          >
            {text}
          </pre>
        </div>
      ))}
      {request.isCommand && (
        <p className="text-muted-foreground">
          {request.isConfined
            ? 'Your Mac keeps this command inside the workspace: it can’t open your documents or change your other files. It can still use the internet.'
            : 'If you allow a command, it can also reach files outside the workspace.'}
        </p>
      )}
      <ErrorText error={answer.error} />
      <div className="flex gap-2">
        <Button size="sm" disabled={isAnswered} onClick={() => answer.mutate(true)}>
          Allow once
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={isAnswered}
          onClick={() => answer.mutate(false)}
        >
          Don’t allow
        </Button>
      </div>
    </section>
  );
}

function Message({ author, children }: { author: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground text-xs font-medium">{author}</p>
      {children}
    </div>
  );
}

function Entry({ entry }: { entry: SessionEntry }) {
  switch (entry.kind) {
    case 'user':
      return (
        <Message author="You">
          <p className="bg-muted rounded-md p-3 text-sm break-words whitespace-pre-wrap">
            {entry.text}
          </p>
        </Message>
      );
    case 'claude':
      return (
        <Message author="Claude">
          <Markdown content={entry.text} />
        </Message>
      );
    case 'error':
      return <p className="text-destructive text-sm whitespace-pre-line">{entry.text}</p>;
    case 'tool':
      return (
        <p className="text-muted-foreground flex gap-2 text-xs">
          <span className="font-medium">{entry.name}</span>
          <span className="min-w-0 flex-1 truncate" title={entry.summary}>
            {entry.summary}
          </span>
          <span
            className={cn(
              entry.state === 'failed' && 'text-destructive',
              entry.state === 'denied' && 'text-warning',
            )}
          >
            {TOOL_LABELS[entry.state]}
          </span>
        </p>
      );
  }
}

/** Shows what changed in the task's definition, for the user to approve. */
function DefinitionApproval({ sessionId }: { sessionId: string }) {
  const change = useDefinitionChange(sessionId);
  const approve = useMutation({
    mutationFn: (definition: string) => window.gaf.approveDefinition(sessionId, definition),
  });
  if (!change.data) return <ErrorText error={change.error} />;
  const { before, after } = change.data;
  return (
    <section
      aria-label="New definition"
      className="border-warning space-y-3 rounded-lg border p-4 text-sm"
    >
      <h2 className="flex items-center gap-2 font-medium">
        <TriangleAlert aria-hidden className="text-warning size-4" />
        The task’s definition changed
      </h2>
      <p>
        Check that it says what you want. Claude can’t change the task’s code until you approve it.
        To ask for corrections, reply below instead.
      </p>
      <div
        role="group"
        aria-label="Changes in the definition"
        className="bg-muted rounded-md p-3 font-mono text-xs break-words whitespace-pre-wrap"
      >
        {onlyChanges(diffLines(before, after)).map((line, index) =>
          typeof line === 'number' ? (
            <p key={index} className="text-muted-foreground py-1 font-sans">
              {line === 1 ? '1 unchanged line' : `${line} unchanged lines`}
            </p>
          ) : (
            <p
              key={index}
              className={cn(
                line.kind === 'added' && 'bg-success/15',
                line.kind === 'removed' && 'bg-destructive/15 line-through',
              )}
            >
              {line.kind !== 'same' && (
                <span className="sr-only">{line.kind === 'added' ? 'Added: ' : 'Removed: '}</span>
              )}
              {line.text || ' '}
            </p>
          ),
        )}
      </div>
      <ErrorText error={approve.error} />
      <Button size="sm" disabled={approve.isPending} onClick={() => approve.mutate(after)}>
        {approve.isPending ? 'Approving…' : 'Approve and continue'}
      </Button>
    </section>
  );
}

function Conversation({
  session,
  onOpenTask,
}: {
  session: SessionDetail;
  onOpenTask: ((taskId: string) => void) | undefined;
}) {
  const { id, entries, draft, requests, status, tokens } = session;
  const stop = useMutation({ mutationFn: () => window.gaf.stopSession(id) });
  const isActive = status === 'working' || status === 'waiting';
  const end = useRef<HTMLDivElement>(null);
  // Follow new content, unless the user has scrolled up to read something.
  const isAtEnd = useRef(true);
  useEffect(() => {
    if (!end.current) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => (isAtEnd.current = entry?.isIntersecting ?? true),
      { rootMargin: '0px 0px 150px 0px' },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (isAtEnd.current) end.current?.scrollIntoView({ block: 'end' });
  }, [entries.length, draft, requests.length]);

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold break-words">{session.title}</h2>
        {session.task && onOpenTask && (
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0"
            onClick={() => session.task && onOpenTask(session.task.id)}
          >
            Task: {session.task.name}
          </Button>
        )}
        <p role="status" className="text-muted-foreground text-sm">
          {STATUS_LABELS[status]}
          {tokens > 0 && ` · ${tokens.toLocaleString('en')} tokens used`}
        </p>
      </header>
      <div className="space-y-4">
        {entries.map((entry, index) => (
          <Entry key={index} entry={entry} />
        ))}
        {draft && <Entry entry={{ kind: 'claude', text: draft }} />}
      </div>
      {requests.map((request) => (
        <Permission key={request.id} sessionId={id} request={request} />
      ))}
      {isActive ? (
        <Button variant="outline" size="sm" disabled={stop.isPending} onClick={() => stop.mutate()}>
          <Square aria-hidden />
          {stop.isPending ? 'Stopping…' : 'Stop'}
        </Button>
      ) : (
        <>
          {session.task && <DefinitionApproval sessionId={id} />}
          <Composer
            label="Reply"
            action="Send"
            onSend={(message) => window.gaf.sendToSession(id, message)}
          />
        </>
      )}
      <ErrorText error={stop.error} />
      <div ref={end} />
    </div>
  );
}

export function SessionView({
  id,
  onBack,
  onOpenTask,
}: {
  id: string;
  onBack: () => void;
  /** Absent if the user is already on the task's page. */
  onOpenTask?: (taskId: string) => void;
}) {
  const query = useSession(id);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Button variant="ghost" size="sm" className="-ml-3" onClick={onBack}>
        <ArrowLeft aria-hidden />
        {onOpenTask ? 'All sessions' : 'This task’s sessions'}
      </Button>
      <QueryView query={query} loading="Reading the session…" failed="The session can’t be shown">
        {(session) => <Conversation session={session} onOpenTask={onOpenTask} />}
      </QueryView>
    </div>
  );
}

/** A box to start a session, or the steps to set up Claude Code first. */
export function SessionStarter({
  taskId,
  suggestions,
  limits,
  onStarted,
}: {
  taskId?: string;
  suggestions?: Suggestion[];
  /** Shows how much of the plan is used. Without it, the setup is only shown if needed. */
  limits?: PlanLimit[];
  onStarted: (sessionId: string) => void;
}) {
  const claude = useClaude();
  return (
    <QueryView
      query={claude}
      loading="Looking for Claude Code…"
      failed="Claude Code can’t be checked"
    >
      {(info) => (
        <>
          {info.payment && (
            <Composer
              label="What do you want to do?"
              action="Start session"
              suggestions={suggestions}
              onSend={async (message) => onStarted(await window.gaf.startSession(message, taskId))}
            />
          )}
          {(limits || !info.payment) && <ClaudeSetup claude={info} limits={limits ?? []} />}
        </>
      )}
    </QueryView>
  );
}

export function SessionList({
  sessions,
  showTask = false,
  onOpen,
}: {
  sessions: SessionSummary[];
  showTask?: boolean;
  onOpen: (sessionId: string) => void;
}) {
  if (sessions.length === 0) return <Empty>No sessions yet.</Empty>;
  return (
    <ul className="divide-y rounded-lg border">
      {sessions.map(({ id, task, title, status, updatedAt }) => (
        <li key={id}>
          <button
            type="button"
            onClick={() => onOpen(id)}
            className="hover:bg-accent focus-visible:ring-ring flex w-full items-center gap-4 px-4 py-3 text-left text-sm outline-none focus-visible:ring-2"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{title}</span>
              {showTask && (
                <span className="text-muted-foreground block truncate text-xs">
                  {task?.name ?? 'Whole workspace'}
                </span>
              )}
            </span>
            <span className={cn(status === 'waiting' && 'text-warning')}>
              {STATUS_LABELS[status]}
            </span>
            <span className="text-muted-foreground text-xs">{fullTime(updatedAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
