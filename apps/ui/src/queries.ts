import type { RunFilter, WorkspaceState } from '@gaf/console-core/ipc';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

const REFRESH_MS = 60_000;

export const useAppInfo = () =>
  useQuery({ queryKey: ['app-info'], queryFn: () => window.gaf.getAppInfo() });

export const useConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: () => window.gaf.getConfig() });

export const useWorkspaces = () =>
  useQuery({ queryKey: ['workspaces'], queryFn: () => window.gaf.getWorkspaces() });

/** Tasks of the active workspace. The ID keeps the data of different workspaces apart. */
export const useTasks = (workspaceId: string) =>
  useQuery({
    queryKey: ['tasks', workspaceId],
    queryFn: () => window.gaf.listTasks(),
    // An unfinished run becomes "possibly interrupted" as time passes, without a file change.
    refetchInterval: REFRESH_MS,
  });

export const useTask = (workspaceId: string, taskId: string) =>
  useQuery({
    queryKey: ['tasks', workspaceId, taskId],
    queryFn: () => window.gaf.getTask(taskId),
  });

/** Runs of one task, or of every task. */
export const useRuns = (workspaceId: string, filter: RunFilter = {}) =>
  useQuery({
    queryKey: ['runs', workspaceId, filter],
    queryFn: () => window.gaf.listRuns(filter),
    refetchInterval: REFRESH_MS,
  });

export const useRegistry = (workspaceId: string) =>
  useQuery({ queryKey: ['registry', workspaceId], queryFn: () => window.gaf.getRegistry() });

/** Adds, opens, or removes a workspace, then shows the new state. */
export function useWorkspaceAction<T>(action: (input: T) => Promise<WorkspaceState>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: (state) => client.setQueryData(['workspaces'], state),
  });
}

/** Reloads data when the workspace's files change. */
export function useWorkspaceChanges() {
  const client = useQueryClient();
  useEffect(
    () =>
      window.gaf.onWorkspaceChanged((kinds) => {
        for (const kind of kinds) void client.invalidateQueries({ queryKey: [kind] });
      }),
    [client],
  );
}
