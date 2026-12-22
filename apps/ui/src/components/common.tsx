import type { Environment, Issue, RunStatus, TaskSummary } from '@gaf/console-core/ipc';
import {
  Check,
  ChevronRight,
  CircleHelp,
  CircleSlash,
  LoaderCircle,
  TriangleAlert,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { errorText, ISSUE_LABELS, RUN_STATUS_LABELS, valueLabel } from '@/lib/format';
import { cn } from '@/lib/utils';

export const fieldClass =
  'border-input bg-background focus-visible:ring-ring h-9 rounded-md border px-2 text-sm outline-none focus-visible:ring-2';

const RUN_STATUS_STYLES = {
  running: { Icon: LoaderCircle, color: 'animate-pulse motion-reduce:animate-none' },
  interrupted: { Icon: CircleSlash, color: 'text-warning' },
  success: { Icon: Check, color: 'text-success' },
  failed: { Icon: X, color: 'text-destructive' },
  unconfirmed: { Icon: CircleHelp, color: 'text-warning' },
  'possibly-interrupted': { Icon: TriangleAlert, color: 'text-warning' },
};

export function RunStatusLabel({ status }: { status: RunStatus }) {
  const { Icon, color } = RUN_STATUS_STYLES[status];
  return (
    <span className={cn('flex items-center gap-1.5', color)}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {RUN_STATUS_LABELS[status]}
    </span>
  );
}

function Badge({ children, isProduction }: { children: ReactNode; isProduction?: boolean }) {
  return (
    <span
      className={cn(
        'inline-block rounded-md px-2 py-0.5 text-xs font-normal',
        isProduction ? 'bg-production/10 text-production font-medium' : 'bg-secondary',
      )}
    >
      {children}
    </span>
  );
}

/** True while the copy in Test is ahead of a version that people use in production. */
export const isBeingUpdated = ({ production, status }: TaskSummary): boolean =>
  production !== undefined && status !== 'ACTIVE' && status !== 'DEPRECATED';

/** Where a task is. A deployed task that is being updated has two answers: one per version. */
export function TaskStatus({ task }: { task: TaskSummary }) {
  const isUpdate = isBeingUpdated(task);
  const version = task.production?.version ?? (task.status === 'ACTIVE' ? task.version : '');
  return (
    <span className="flex flex-wrap gap-1">
      {(isUpdate || task.status === 'ACTIVE') && (
        <Badge isProduction>In production{version && `: version ${version}`}</Badge>
      )}
      {task.status !== 'ACTIVE' && (
        <Badge>
          {isUpdate && 'Update: '}
          {valueLabel(task.status)}
        </Badge>
      )}
    </span>
  );
}

/** Production stands out, because its runs use the real version of a task. */
export function EnvironmentLabel({ environment }: { environment: Environment }) {
  if (environment !== 'production') return valueLabel(environment);
  return (
    <span className="bg-production/10 text-production inline-block rounded-md px-1.5 py-0.5 text-xs font-medium">
      {valueLabel(environment)}
    </span>
  );
}

export function IssueList({ issues, explain = false }: { issues: Issue[]; explain?: boolean }) {
  return issues.map((issue, index) => (
    <div key={index} className="mt-1 text-xs">
      <p className="text-warning flex items-center gap-1.5">
        <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
        {ISSUE_LABELS[issue.code]}
      </p>
      {explain && <p className="text-muted-foreground mt-0.5 break-words">{issue.message}</p>}
    </div>
  ));
}

export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="search"
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn(fieldClass, 'w-52 px-3')}
    />
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn(fieldClass, 'max-w-52')}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/** Shows a query's loading or error state, or its data. */
export function QueryView<T>({
  query,
  loading,
  failed,
  children,
}: {
  query: { data: T | undefined; error: Error | null; refetch: () => Promise<unknown> };
  loading: string;
  failed: string;
  children: (data: T) => ReactNode;
}) {
  // Data from before a failed reload would look current, so the error replaces it.
  if (query.error) {
    return (
      <div role="alert" className="space-y-3 text-sm">
        <p className="font-medium">{failed}</p>
        <p className="whitespace-pre-line">{errorText(query.error)}</p>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (query.data === undefined) return <p role="status">{loading}</p>;
  return children(query.data);
}

/** Marks a row that expands. Its <details> element needs the "group" class. */
export function ExpandIcon() {
  return (
    <ChevronRight
      aria-hidden
      className="text-muted-foreground mt-0.5 size-4 transition-transform group-open:rotate-90"
    />
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground py-8 text-center text-sm">{children}</p>;
}

/** A list of labels and values. Rows without a value are left out. */
export function Facts({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[9rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
      {items
        .filter(([, value]) => value && !(Array.isArray(value) && value.length === 0))
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
