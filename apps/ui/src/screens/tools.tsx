import type { ClaudeInfo, NodeInfo, ToolsInfo } from '@gaf/console-core/ipc';
import { Check, Minus, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Command, ErrorText, paymentText, SetupSteps } from '@/components/sessions';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  useAppInfo,
  useChooseClaude,
  useChooseNode,
  useClaude,
  useNode,
  useTools,
} from '@/queries';

interface Tool {
  name: string;
  isNeeded: boolean;
  isReady: boolean;
  /** What is wrong, or that it's ready. */
  status: string;
  purpose: string;
  version?: string | undefined;
  path?: string | undefined;
  /** More about the tool, or how to get it. */
  details?: ReactNode;
  choose?: { label: string; error: Error | null; onClick: () => void };
}

function ToolCard({ tool }: { tool: Tool }) {
  const { name, isNeeded, isReady, status, purpose, version, path, details, choose } = tool;
  const Icon = isReady ? Check : isNeeded ? TriangleAlert : Minus;
  const color = isReady ? 'text-success' : isNeeded ? 'text-warning' : 'text-muted-foreground';
  return (
    <section aria-label={name} className="space-y-2 rounded-lg border p-5 text-sm">
      <div className="flex items-center gap-3">
        <h2 className="font-medium">{name}</h2>
        <span className={cn('flex items-center gap-1.5', color)}>
          <Icon aria-hidden className="size-4 shrink-0" />
          {status}
        </span>
        <span className="text-muted-foreground ml-auto text-xs">
          {isNeeded ? 'Needed' : 'Optional'}
        </span>
      </div>
      <p>{purpose}</p>
      {details}
      {path && (
        <p className="text-muted-foreground text-xs break-all">
          {version && `Version ${version}, `}
          {path}
        </p>
      )}
      {choose && (
        <>
          <ErrorText error={choose.error} />
          <Button variant="outline" size="sm" onClick={choose.onClick}>
            {choose.label}
          </Button>
        </>
      )}
    </section>
  );
}

function nodeTool({ supported, problem, path, version }: NodeInfo): Tool {
  return {
    name: 'Node.js',
    isNeeded: true,
    isReady: supported,
    status: supported ? 'Ready' : path ? 'Too old' : 'Not installed',
    purpose: 'Runs the tasks, and the framework’s scripts that register and deploy them.',
    version,
    path,
    details: (
      <>
        {problem && <p className="text-warning">{problem}</p>}
        {!supported && <p>Install it from nodejs.org, then select Check again.</p>}
      </>
    ),
  };
}

function claudeTool(claude: ClaudeInfo, isWindows: boolean): Tool {
  const { path, version, supported, payment, problem } = claude;
  const isReady = supported && payment !== undefined;
  return {
    name: 'Claude Code',
    isNeeded: true,
    isReady,
    status: isReady ? 'Ready' : !path ? 'Not installed' : supported ? 'Not signed in' : 'Too old',
    purpose: 'Creates, changes, and validates tasks with you. Running tasks works without it.',
    version,
    path,
    details: (
      <>
        {problem && <p className="text-warning">{problem}</p>}
        {payment ? (
          <p>{paymentText(payment)}</p>
        ) : (
          <SetupSteps claude={claude} isWindows={isWindows} />
        )}
      </>
    ),
  };
}

function otherTools({ git, python, runtime }: ToolsInfo, isWindows: boolean): Tool[] {
  const usesPython = runtime === 'python';
  return [
    {
      name: 'Git',
      isNeeded: false,
      isReady: git.path !== undefined,
      status: git.path ? 'Ready' : 'Not installed',
      purpose:
        'Downloads the framework, and keeps a history of your files. This app works without it.',
      ...git,
      details:
        !git.path &&
        (isWindows ? (
          <p>To install it, go to git-scm.com.</p>
        ) : (
          <>
            <p>To install it, run this in a Terminal window:</p>
            <Command>xcode-select --install</Command>
          </>
        )),
    },
    {
      name: 'Python',
      isNeeded: usesPython,
      isReady: python.path !== undefined,
      status: python.path ? 'Ready' : 'Not installed',
      purpose: usesPython
        ? 'This workspace is set to write new tasks in Python.'
        : `Only for tasks that are written in Python.${runtime ? ' New tasks in this workspace use Node.js.' : ''}`,
      ...python,
      details: (
        <>
          {usesPython && (
            <p className="text-warning">
              This app can’t run Python tasks yet. It only runs tasks with a run.js file.
            </p>
          )}
          {!python.path && <p>To install it, go to python.org.</p>}
        </>
      ),
    },
  ];
}

/** Shows the programs that the app and its tasks use, and how to get the ones that are missing. */
export function ToolsScreen({ workspaceId }: { workspaceId: string }) {
  const isWindows = useAppInfo().data?.platform === 'win32';
  const node = useNode();
  const claude = useClaude();
  const others = useTools(workspaceId);
  const chooseNode = useChooseNode();
  const chooseClaude = useChooseClaude();

  const queries = [node, claude, others];
  const isChecking = queries.some(({ isFetching }) => isFetching);
  const errors = queries.flatMap(({ error }) => (error ? [error] : []));
  const tools: Tool[] = [
    ...(node.data
      ? [
          {
            ...nodeTool(node.data),
            choose: {
              label: 'Choose another Node',
              error: chooseNode.error,
              onClick: () => chooseNode.mutate(),
            },
          },
        ]
      : []),
    ...(claude.data
      ? [
          {
            ...claudeTool(claude.data, isWindows),
            choose: {
              label: 'Choose another Claude Code',
              error: chooseClaude.error,
              onClick: () => chooseClaude.mutate(),
            },
          },
        ]
      : []),
    ...(others.data ? otherTools(others.data, isWindows) : []),
  ];
  const missing = tools.filter(({ isNeeded, isReady }) => isNeeded && !isReady);
  const isComplete = queries.every(({ data }) => data !== undefined);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <header className="flex items-start gap-4">
        <div className="mr-auto space-y-1">
          <h1 className="text-xl font-semibold">Tools</h1>
          <p className="text-muted-foreground text-sm">
            Programs on this computer that the app and your tasks use. The app doesn’t install them.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={isChecking}
          onClick={() => queries.forEach((query) => void query.refetch())}
        >
          {isChecking ? 'Checking…' : 'Check again'}
        </Button>
      </header>
      {errors.map((error, index) => (
        <p key={index} role="alert" className="text-destructive text-sm">
          A tool couldn’t be checked: {errorText(error)}
        </p>
      ))}
      {isComplete && (
        <p role="status" className="text-sm font-medium">
          {missing.length === 0
            ? 'Everything this workspace needs is ready.'
            : `Needs your attention: ${missing.map(({ name }) => name).join(', ')}.`}
        </p>
      )}
      {tools.map((tool) => (
        <ToolCard key={tool.name} tool={tool} />
      ))}
    </div>
  );
}
