import type { z } from 'zod';
import type { PlanLimit } from '../ipc/index';

/** The name under which the app offers its own tools to the AI. */
export const CONSOLE_SERVER = 'gaf-console';

/** Something that happened while the AI worked, in the same form for every AI. */
export type AgentEvent =
  /** The AI's own ID of the conversation, which continues it later. */
  | { type: 'started'; conversationId: string }
  /** A part of an answer that is still being written. */
  | { type: 'delta'; text: string }
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool-result'; id: string; failed: boolean }
  | { type: 'limits'; limits: PlanLimit[] }
  | { type: 'usage'; tokens: number }
  | { type: 'error'; text: string };

/** A tool that the app offers to the AI. It returns a text, or throws. */
export interface AgentTool {
  name: string;
  description: string;
  input: z.ZodObject;
  run: (input: Record<string, unknown>) => Promise<string>;
}

export type Answer = { allow: true } | { allow: false; message: string };

export interface ToolCall {
  id: string;
  /** Named as in Claude Code: "Write", "Bash", or "mcp__gaf-console__" and the app's own tool. */
  tool: string;
  input: Record<string, unknown>;
  /** Aborted when the AI no longer waits for the answer. */
  signal: AbortSignal;
}

/** One message from the user, with everything that the AI needs to answer it. */
export interface AgentRequest {
  programPath: string;
  env: NodeJS.ProcessEnv;
  /** The folder in which the AI works. */
  cwd: string;
  otherFolders: string[];
  /** The folder with the GAF skills, as a Claude Code plugin. */
  pluginPath: string;
  instructions: string;
  prompt: string;
  /** Continues this conversation. */
  conversationId?: string | undefined;
  tools: AgentTool[];
  /** Files in `cwd` that the AI must never open, as patterns in the style of `.gitignore`. */
  secretFiles: string[];
  /** Decides about everything that the AI can't do without permission. */
  ask: (call: ToolCall) => Promise<Answer>;
  /** Changes the command that starts the AI, so that the system limits what it can do. */
  wrapCommand?: ((program: string, args: string[]) => [string, string[]]) | undefined;
}

export interface AgentRun {
  /** Ends when the AI has answered. Throws if it ended in another way. */
  events: AsyncIterable<AgentEvent>;
  /** Asks the AI to stop. */
  stop: () => void;
  /** Ends the AI, and everything that it started, right away. */
  kill: () => void;
}

/**
 * Runs an AI that the user installed. A connector must pass on every request for permission: an AI
 * that can change files without asking can't be used here.
 */
export type Connector = (request: AgentRequest) => AgentRun;
