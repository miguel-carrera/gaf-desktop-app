import type { ValidationCheck, ValidationState } from '@gaf/console-core/ipc';
import { Markdown } from '@/components/markdown';
import { fullTime } from '@/lib/format';
import { cn } from '@/lib/utils';

const RESULTS: Record<ValidationCheck['result'], { label: string; className: string }> = {
  pass: { label: 'Passed', className: 'text-success' },
  fail: { label: 'Failed', className: 'text-destructive' },
  'not-applicable': { label: 'Not applicable', className: 'text-muted-foreground' },
};

const TEST_RUNS: Record<ValidationState['testRun'], string> = {
  none: 'The task hasn’t run in Test yet.',
  outdated: 'The code changed after the last run in Test.',
  failed: 'The last run in Test failed.',
  unfinished: 'The last run in Test has no result yet.',
  success: 'The last run in Test succeeded.',
};

/** What Claude checked, with its proof, and what the app itself knows about the last Test run. */
export function ValidationReport({ validation }: { validation: ValidationState }) {
  const { stage, checks, checkedAt, testRun } = validation;
  if (stage === 'none' || !checkedAt) return null;
  const failed = checks.filter(({ result }) => result === 'fail').length;
  const passed = checks.filter(({ result }) => result === 'pass').length;
  return (
    <section aria-label="Validation report" className="space-y-2 border-t pt-3">
      <p className="font-medium">Validation report</p>
      {stage === 'outdated' && (
        <p className="text-warning">The task changed after this report, so it no longer counts.</p>
      )}
      <p className={cn(testRun === 'success' ? 'text-success' : 'text-warning')}>
        {TEST_RUNS[testRun]}
      </p>
      <details open={stage === 'passed' || stage === 'failed'}>
        <summary className="cursor-pointer">
          {passed} passed, {failed} failed · {fullTime(checkedAt)}
        </summary>
        <ul className="mt-2 space-y-3">
          {checks.map(({ name, result, evidence }, index) => (
            <li key={index}>
              <p>
                <span className={RESULTS[result].className}>{RESULTS[result].label}</span>: {name}
              </p>
              <div className="text-muted-foreground">
                <Markdown content={evidence} />
              </div>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
