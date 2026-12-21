#!/usr/bin/env node
/**
 * Test script for log-writer client.
 * Run: node shared/clients/log-writer/scripts/test.js
 * Or: npm run test:log-writer
 */

import fs from "node:fs";
import { createLogWriter } from "./index.js";

async function main() {
  console.log("\n--- Testing Log Writer ---\n");

  const logger = createLogWriter({
    taskId: "test-clients",
    taskName: "Client Integration Test",
    agentId: "test-script",
    environment: "test",
  });

  const startPath = logger.start();
  console.log("✓ logger.start() — wrote to:", startPath);

  const completePath = logger.complete("success");
  console.log("✓ logger.complete('success') — updated:", completePath);

  const content = JSON.parse(fs.readFileSync(completePath, "utf8"));
  const required = ["agent_id", "task_name", "task_id", "status", "created_at", "completed_at"];
  const missing = required.filter((k) => !(k in content));

  if (missing.length > 0) {
    throw new Error(`Log entry missing fields: ${missing.join(", ")}`);
  }
  if (content.status !== "success") {
    throw new Error(`Expected status 'success', got '${content.status}'`);
  }

  console.log("✓ Log entry valid:", JSON.stringify(content, null, 2));
  console.log("\nLog Writer: OK\n");
}

main().catch((err) => {
  console.error("Log Writer FAILED:", err.message);
  process.exit(1);
});
