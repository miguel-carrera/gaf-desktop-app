import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';

export function App() {
  const appInfo = useQuery({ queryKey: ['app-info'], queryFn: () => window.gaf.getAppInfo() });

  const config = useQuery({ queryKey: ['config'], queryFn: () => window.gaf.getConfig() });

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-8">
      <div className="space-y-2 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">GAF Console</h1>
        <p className="text-muted-foreground text-sm">No workspace is open.</p>
      </div>

      {config.isSuccess && (
        <section aria-label="Mode" className="max-w-lg space-y-1 text-center text-sm">
          <p className="font-medium">
            {config.data.mode === 'developer' ? 'Developer mode' : 'Read-only mode'}
          </p>
          <p className="text-muted-foreground">
            {config.data.mode === 'developer'
              ? 'You can view, run, create, and change tasks.'
              : 'You can view and run tasks.'}
          </p>
          {config.data.problem && (
            <p role="alert" className="text-destructive whitespace-pre-line">
              The config file has a problem, so the app is using read-only mode.{'\n'}
              {config.data.problem}
            </p>
          )}
          <p className="text-muted-foreground text-xs break-all">{config.data.file}</p>
        </section>
      )}

      {appInfo.isPending && <p role="status">Connecting to the app…</p>}

      {appInfo.isError && (
        <div role="alert" className="flex flex-col items-center gap-3 text-sm">
          <p>The app didn’t respond: {appInfo.error.message}</p>
          <Button variant="outline" onClick={() => void appInfo.refetch()}>
            Try again
          </Button>
        </div>
      )}

      {appInfo.isSuccess && (
        <dl className="text-muted-foreground grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <dt className="text-right">Console</dt>
          <dd>{appInfo.data.appVersion}</dd>
          <dt className="text-right">Electron</dt>
          <dd data-testid="electron-version">{appInfo.data.electronVersion}</dd>
          <dt className="text-right">Node</dt>
          <dd>{appInfo.data.nodeVersion}</dd>
          <dt className="text-right">Platform</dt>
          <dd>{appInfo.data.platform}</dd>
        </dl>
      )}
    </main>
  );
}
