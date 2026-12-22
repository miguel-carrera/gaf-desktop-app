import type { Environment, TaskParameter } from '@gaf/console-core/ipc';
import { useId, useState } from 'react';
import { fieldClass } from '@/components/common';
import { Button } from '@/components/ui/button';
import { initialValue } from '@/lib/parameters';
import { cn } from '@/lib/utils';

function ParameterField({
  parameter,
  value,
  onChange,
}: {
  parameter: TaskParameter;
  value: string;
  onChange: (value: string) => void;
}) {
  const { label, type, required, options, help } = parameter;
  const id = useId();
  const shared = {
    id,
    value,
    required,
    'aria-describedby': help ? `${id}-help` : undefined,
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="font-medium">
        {label}
        {!required && <span className="text-muted-foreground font-normal"> (optional)</span>}
      </label>
      {options ? (
        <select
          {...shared}
          onChange={(event) => onChange(event.target.value)}
          className={cn(fieldClass, 'block w-full max-w-72')}
        >
          {/* A required list only needs this until something is chosen. */}
          {(!required || !value) && <option value="">{required ? 'Choose…' : 'Not set'}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...shared}
          type={type}
          step={type === 'number' ? 'any' : undefined}
          onChange={(event) => onChange(event.target.value)}
          className={cn(fieldClass, 'block w-full max-w-72 px-3')}
        />
      )}
      {help && (
        <p id={`${id}-help`} className="text-muted-foreground text-xs">
          {help}
        </p>
      )}
    </div>
  );
}

/** Asks for the parameters of a task before it starts. The fields come from its manifest. */
export function RunForm({
  taskName,
  environment,
  parameters,
  isStarting,
  onStart,
  onCancel,
}: {
  taskName: string;
  environment: Environment;
  parameters: TaskParameter[];
  isStarting: boolean;
  onStart: (values: Record<string, string>) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(parameters.map((parameter) => [parameter.name, initialValue(parameter)])),
  );
  const title = `Run ${taskName} in ${environment === 'test' ? 'Test' : 'production'}`;
  return (
    <form
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        onStart(values);
      }}
      className="mt-4 space-y-4 rounded-lg border p-5 text-sm"
    >
      <h2 className="font-medium">{title}</h2>
      {parameters.map((parameter) => (
        <ParameterField
          key={parameter.name}
          parameter={parameter}
          value={values[parameter.name] ?? ''}
          onChange={(value) => setValues((before) => ({ ...before, [parameter.name]: value }))}
        />
      ))}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={isStarting}>
          {isStarting ? 'Starting…' : 'Start'}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
