import type { TaskRegistration, TaskSummary } from '@gaf/console-core/ipc';
import { ArrowLeft } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ActionOutcome } from '@/components/actions';
import { fieldClass, SelectField } from '@/components/common';
import { Button } from '@/components/ui/button';
import { valueLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useAction } from '@/queries';

const TEXT_FIELDS: { field: keyof TaskRegistration; label: string; hint: string }[] = [
  { field: 'name', label: 'Name', hint: 'For example: Daily Sales Summary' },
  { field: 'id', label: 'Task ID', hint: 'Also the folder name. For example: daily-sales-summary' },
  { field: 'owner', label: 'Owner', hint: 'The team or person responsible' },
  { field: 'businessGoal', label: 'Goal', hint: 'What this task is for' },
  { field: 'successMetric', label: 'Success measure', hint: 'How you know that it works' },
  { field: 'version', label: 'Version', hint: 'For example: 1.0.0' },
];

const options = (...values: string[]) =>
  values.map((value) => ({ value, label: valueLabel(value) }));
const TRIGGERS = options('MANUAL', 'SCHEDULE', 'EVENT');
const TIERS = options('SIMPLE', 'MID_COMPLEX', 'COMPLEX');

/** Uses a value from the task's files only if the catalog accepts it. */
const known = (choices: { value: string }[], value: string | undefined) =>
  choices.find((choice) => choice.value === value)?.value ?? choices[0]?.value ?? '';

export function RegisterTaskScreen({
  task,
  onBack,
  onRegistered,
}: {
  /** A task that has a folder but isn't in the catalog. Without it, the form starts empty. */
  task?: TaskSummary | undefined;
  onBack: () => void;
  onRegistered: (taskId: string) => void;
}) {
  const [values, setValues] = useState<TaskRegistration>({
    id: task?.id ?? '',
    name: task?.name ?? '',
    version: task?.version || '1.0.0',
    owner: task?.owner ?? '',
    trigger: known(TRIGGERS, task?.trigger),
    complexityTier: known(TIERS, task?.complexityTier),
    businessGoal: task?.businessGoal ?? '',
    successMetric: task?.successMetric ?? '',
  });
  const set = (field: keyof TaskRegistration) => (value: string) =>
    setValues((current) => ({ ...current, [field]: value }));
  const register = useAction((input: TaskRegistration) => window.gaf.registerTask(input));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    register.mutate(values, {
      onSuccess: (record) => {
        if (record?.succeeded) onRegistered(values.id.trim());
      },
    });
  };

  return (
    <div className="max-w-xl space-y-4">
      <Button variant="ghost" size="sm" className="-ml-3" onClick={onBack}>
        <ArrowLeft aria-hidden />
        Back
      </Button>
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">Register a task</h1>
        <p className="text-muted-foreground text-sm">
          {task
            ? 'Adds this task to the catalog. Its status and libraries come from its own files.'
            : 'Adds the task to the catalog as a draft. Its folder is created separately.'}
        </p>
      </header>
      <form onSubmit={submit} className="space-y-4">
        {TEXT_FIELDS.map(({ field, label, hint }) => (
          <label key={field} className="block space-y-1 text-sm">
            <span className="font-medium">{label}</span>
            <input
              value={values[field]}
              // The ID of an existing task is the name of its folder.
              readOnly={field === 'id' && task !== undefined}
              onChange={(event) => set(field)(event.target.value)}
              placeholder={hint}
              className={cn(fieldClass, 'read-only:bg-muted block w-full px-3')}
            />
          </label>
        ))}
        <div className="flex gap-4 text-sm">
          <div className="space-y-1">
            <p className="font-medium">Trigger</p>
            <SelectField
              label="Trigger"
              value={values.trigger}
              onChange={set('trigger')}
              options={TRIGGERS}
            />
          </div>
          <div className="space-y-1">
            <p className="font-medium">Complexity</p>
            <SelectField
              label="Complexity"
              value={values.complexityTier}
              onChange={set('complexityTier')}
              options={TIERS}
            />
          </div>
        </div>
        <ActionOutcome action={register} />
        <Button type="submit" disabled={register.isPending}>
          Register
        </Button>
      </form>
    </div>
  );
}
