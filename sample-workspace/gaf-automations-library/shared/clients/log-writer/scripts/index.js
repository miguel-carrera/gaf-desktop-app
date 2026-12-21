/**
 * GAF Automation Log Writer
 *
 * Writes automation run logs to Logs/Test/ or Logs/Production/.
 * One JSON file per run: {task_id}_{timestamp}_{status}.json
 * - While the run is in progress, a temporary file {task_id}_{timestamp}.json is used.
 * - On completion, the temporary file (if present) is renamed to include the final status.
 *
 * Status values: running | success | failed (see schemas/allowed-values.md)
 *
 * @example
 *   const { createLogWriter } = await import('./shared/clients/log-writer/scripts/index.js');
 *   const logger = createLogWriter({ taskId: 'my-task', taskName: 'My Task', agentId: 'agent-1', environment: 'test' });
 *   logger.start();
 *   try {
 *     // ... do work
 *     logger.complete('success');
 *   } catch (err) {
 *     logger.complete('failed', err.message);
 *   }
 */

import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const ALLOWED_STATUSES = ["running", "success", "failed"];

// Root of the automations library (folder containing shared/, Test/, Production/, logs/) — resolved by traversal, no folder name
const LIBRARY_ROOT = path.resolve(__dirname, "..", "..", "..", "..");

let _configCache = null;

function loadConfig() {
  if (_configCache) return _configCache;
  const configPath = path.join(__dirname, "..", "config.json");
  const raw = fs.readFileSync(configPath, "utf8");
  const config = JSON.parse(raw);
  if (!config.logsPath || !config.logsPath.test || !config.logsPath.production) {
    throw new Error("config.json must define logsPath.test and logsPath.production");
  }
  _configCache = config;
  return config;
}

function getLogsDir(environment) {
  const config = loadConfig();
  const logsPath = config.logsPath[environment] ?? config.logsPath.test;
  const resolved = path.isAbsolute(logsPath)
    ? logsPath
    : path.join(LIBRARY_ROOT, logsPath);
  return path.normalize(resolved);
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function formatTimestamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, "-");
}

/**
 * Create a log writer for a single automation run.
 * @param { object } options
 * @param { string } options.taskId - Task identifier (e.g. from manifest)
 * @param { string } options.taskName - Human-readable task name
 * @param { string } options.agentId - Identifier of the agent running the task
 * @param { 'test' | 'production' } options.environment - Environment
 * @returns { LogWriter }
 */
export function createLogWriter({ taskId, taskName, agentId, environment }) {
  const logsDir = getLogsDir(environment);
  let logFilePath = null;
  let baseFilePath = null;
  let createdAt = null;

  function writeEntry(status, errorMessage = null, phase = "start") {
    ensureDir(logsDir);
    const now = new Date();
    const iso = now.toISOString();

    if (!createdAt) {
      createdAt = iso;
    }

    const createdAtDate = new Date(createdAt);
    const timestamp = formatTimestamp(createdAtDate);

    if (phase === "start") {
      // Initial "running" entry: create a base file without status in the name.
      if (!baseFilePath) {
        const baseFilename = `${taskId}_${timestamp}.json`;
        baseFilePath = path.join(logsDir, baseFilename);
      }
      logFilePath = baseFilePath;
    } else if (phase === "complete") {
      // Final entry: ensure filename includes the final status.
      const finalFilename = `${taskId}_${timestamp}_${status}.json`;
      const finalPath = path.join(logsDir, finalFilename);

      if (!baseFilePath) {
        // No prior start(): single-step completion (e.g. via writeLog()).
        baseFilePath = finalPath;
        logFilePath = finalPath;
      } else {
        // We had a running file; rename it to include the final status if needed.
        if (!logFilePath) {
          logFilePath = baseFilePath;
        }
        if (logFilePath !== finalPath) {
          try {
            if (fs.existsSync(logFilePath)) {
              fs.renameSync(logFilePath, finalPath);
            }
          } catch {
            // If rename fails, fall back to writing directly to the final path.
          }
          logFilePath = finalPath;
        }
      }
    }

    const entry = {
      agent_id: agentId,
      task_name: taskName,
      task_id: taskId,
      status,
      created_at: new Date(createdAt).toISOString(),
    };

    if (errorMessage) {
      entry.error_message = errorMessage;
    }
    if (status !== "running") {
      entry.completed_at = iso;
    }

    fs.writeFileSync(logFilePath, JSON.stringify(entry, null, 2), "utf8");
    return logFilePath;
  }

  return {
    /** Write status: running (call at start) */
    start() {
      return writeEntry("running", null, "start");
    },

    /** Write status: success or failed (call when done) */
    complete(status, errorMessage = null) {
      if (!ALLOWED_STATUSES.includes(status)) {
        throw new Error(`Invalid status: ${status}. Use: running, success, failed`);
      }
      if (status === "running") {
        throw new Error("Use start() for running status");
      }
      return writeEntry(status, errorMessage, "complete");
    },

    /** Get the path to the log file (set after start()) */
    getLogFilePath() {
      return logFilePath;
    },
  };
}

/**
 * Write a complete log entry in one call (for simple cases).
 * @param { object } options - Same as createLogWriter, plus status, errorMessage?
 */
export function writeLog({ taskId, taskName, agentId, environment, status, errorMessage = null }) {
  if (!ALLOWED_STATUSES.includes(status)) {
    throw new Error(`Invalid status: ${status}. Use: running, success, failed`);
  }
  const logger = createLogWriter({ taskId, taskName, agentId, environment });
  return logger.complete(status, errorMessage);
}

export default { createLogWriter, writeLog };
