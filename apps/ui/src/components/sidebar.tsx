import type { AppMode, Workspace } from '@gaf/console-core/ipc';
import { FolderOpen, List, Lock, Wrench } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export type View = 'tasks' | 'workspaces';

function NavButton({
  active,
  className,
  ...props
}: ComponentProps<'button'> & { active: boolean }) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      className={cn(
        'text-muted-foreground hover:bg-accent focus-visible:ring-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 [&_svg]:size-4 [&_svg]:shrink-0',
        active && 'bg-accent text-foreground font-medium',
        className,
      )}
      {...props}
    />
  );
}

export function Sidebar({
  workspace,
  mode,
  view,
  onNavigate,
}: {
  workspace: Workspace;
  mode: AppMode;
  view: View;
  onNavigate: (view: View) => void;
}) {
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r p-3">
      <NavButton
        active={view === 'workspaces'}
        aria-label={`Workspace: ${workspace.name}`}
        className="text-foreground mb-4 font-medium"
        onClick={() => onNavigate('workspaces')}
      >
        <FolderOpen aria-hidden />
        <span className="truncate">{workspace.name}</span>
      </NavButton>
      <nav aria-label="Main" className="space-y-1">
        <NavButton active={view === 'tasks'} onClick={() => onNavigate('tasks')}>
          <List aria-hidden />
          Tasks
        </NavButton>
      </nav>
      <p className="text-muted-foreground mt-auto flex items-center gap-2 px-2 text-xs">
        {mode === 'developer' ? (
          <Wrench aria-hidden className="size-3.5" />
        ) : (
          <Lock aria-hidden className="size-3.5" />
        )}
        {mode === 'developer' ? 'Developer mode' : 'Read-only mode'}
      </p>
    </aside>
  );
}
