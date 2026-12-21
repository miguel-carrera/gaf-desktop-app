import type { RunRecord } from '@gaf/console-core/ipc';
import { useMutation } from '@tanstack/react-query';
import { Square } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/format';
import { useRunOutput } from '@/queries';

/** The output of a run that the app started, and a button to stop it. */
export function RunControls({ run, runId }: { run: RunRecord; runId: string }) {
  const output = useRunOutput(runId);
  const stop = useMutation({ mutationFn: () => window.gaf.stopRun(runId) });
  const box = useRef<HTMLPreElement>(null);
  const followsEnd = useRef(true);
  const text = output.data?.text;
  const isRunning = run.status === 'running';

  // Follow new output, unless the user has scrolled up to read something.
  useLayoutEffect(() => {
    if (box.current && followsEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);

  const error = stop.error ?? output.error;
  return (
    <div className="space-y-3">
      {isRunning && (
        <Button variant="outline" size="sm" disabled={stop.isPending} onClick={() => stop.mutate()}>
          <Square aria-hidden />
          {stop.isPending ? 'Stopping…' : 'Stop'}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {errorText(error)}
        </p>
      )}
      {output.data?.truncated && (
        <p className="text-muted-foreground text-xs">
          The output is long, so only the end is shown.
        </p>
      )}
      {text !== undefined && (
        <pre
          ref={box}
          aria-label="Output"
          tabIndex={0}
          onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
            followsEnd.current = scrollHeight - scrollTop - clientHeight < 20;
          }}
          className="bg-muted max-h-80 overflow-y-auto rounded-md p-3 text-xs break-words whitespace-pre-wrap"
        >
          {text || (isRunning ? 'No output yet.' : 'The task printed nothing.')}
        </pre>
      )}
    </div>
  );
}
