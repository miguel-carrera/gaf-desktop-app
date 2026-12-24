import type { ActionRecord, RunFilter, WorkspaceState } from '@gaf/console-core/ipc';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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

/**
 * The files that a task reads and writes. The main process doesn't watch them, so they are also
 * read again after each run, and when the user comes back to the app.
 */
export const useTaskFiles = (workspaceId: string, taskId: string) =>
  useQuery({
    queryKey: ['files', workspaceId, taskId],
    queryFn: () => window.gaf.listFiles(taskId),
    refetchOnWindowFocus: 'always',
  });

/** Where the workspace keeps the input files of a task that doesn't exist yet. */
export const useNewTaskFiles = (taskId: string) =>
  useQuery({
    // The user can type an ID that isn't one yet, but a letter is enough to find the pattern.
    queryKey: ['files', 'new', taskId],
    queryFn: () => window.gaf.listNewTaskFiles(taskId),
    placeholderData: keepPreviousData,
  });

/** What a run printed. The "runs" key reloads it when the run ends. */
export const useRunOutput = (runId: string) =>
  useQuery({ queryKey: ['runs', 'output', runId], queryFn: () => window.gaf.getRunOutput(runId) });

export const useTools = (workspaceId: string) =>
  useQuery({ queryKey: ['tools', workspaceId], queryFn: () => window.gaf.getTools() });

export const useNode = () => useQuery({ queryKey: ['node'], queryFn: () => window.gaf.getNode() });

export function useChooseNode() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => window.gaf.chooseNode(),
    onSuccess: (node) => client.setQueryData(['node'], node),
  });
}

export const useClaude = () =>
  useQuery({ queryKey: ['claude'], queryFn: () => window.gaf.getClaude() });

export function useChooseClaude() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => window.gaf.chooseClaude(),
    onSuccess: (claude) => client.setQueryData(['claude'], claude),
  });
}

export const useSessions = (workspaceId: string) =>
  useQuery({ queryKey: ['sessions', workspaceId], queryFn: () => window.gaf.listSessions() });

export const useSession = (id: string) =>
  useQuery({ queryKey: ['sessions', 'detail', id], queryFn: () => window.gaf.getSession(id) });

/** Under the "tasks" key, because it changes with the task's files and runs. */
export const useValidation = (workspaceId: string, taskId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['tasks', workspaceId, taskId, 'validation'],
    queryFn: () => window.gaf.getValidation(taskId),
    enabled,
  });

export const useDefinitionChange = (sessionId: string) =>
  useQuery({
    queryKey: ['sessions', 'definition', sessionId],
    queryFn: () => window.gaf.getDefinitionChange(sessionId),
  });

/** Reloads sessions while Claude works in them. */
export function useSessionChanges() {
  const client = useQueryClient();
  useEffect(
    () =>
      window.gaf.onSessionChanged(() => {
        void client.invalidateQueries({ queryKey: ['sessions'] });
      }),
    [client],
  );
}

export const useRegistry = (workspaceId: string) =>
  useQuery({ queryKey: ['registry', workspaceId], queryFn: () => window.gaf.getRegistry() });

/** Under the "tasks" key, because the main process reports library changes as task changes. */
export const useLibraries = (workspaceId: string) =>
  useQuery({
    queryKey: ['tasks', 'libraries', workspaceId],
    queryFn: () => window.gaf.listLibraries(),
  });

export const useActions = (workspaceId: string) =>
  useQuery({ queryKey: ['actions', workspaceId], queryFn: () => window.gaf.listActions() });

/** Runs a framework script. Resolves after the tasks were read again, whatever the result. */
export function useAction<T>(action: (input: T) => Promise<ActionRecord | null>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['tasks'] }),
        client.invalidateQueries({ queryKey: ['actions'] }),
      ]),
  });
}

/** Adds, opens, or removes a workspace, then shows the new state. */
export function useWorkspaceAction<T>(action: (input: T) => Promise<WorkspaceState>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: (state) => client.setQueryData(['workspaces'], state),
  });
}

/** Reloads data when the workspace's files change, or when a run starts, ends, or prints. */
export function useWorkspaceChanges() {
  const client = useQueryClient();
  useEffect(
    () =>
      window.gaf.onRunOutput((runId) => {
        void client.invalidateQueries({ queryKey: ['runs', 'output', runId] });
      }),
    [client],
  );
  useEffect(
    () =>
      window.gaf.onWorkspaceChanged((kinds) => {
        for (const kind of kinds) void client.invalidateQueries({ queryKey: [kind] });
        if (kinds.includes('runs')) void client.invalidateQueries({ queryKey: ['files'] });
      }),
    [client],
  );
}
