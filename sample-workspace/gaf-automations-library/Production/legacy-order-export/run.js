// Legacy Order Export entrypoint. Internal modules live in scripts/.
const path = require('node:path');
const { runTask } = require('./scripts/legacy-order-export-main');

const TASK_ID = 'legacy-order-export';
const environment =
  path.basename(path.dirname(__dirname)) === 'Production' ? 'production' : 'test';

(async () => {
  const { createLogWriter } = await import('../../shared/clients/log-writer_v1.0.0/scripts/index.js');
  const logger = createLogWriter({
    taskId: TASK_ID,
    taskName: 'Legacy Order Export',
    agentId: 'sample-runner',
    environment,
  });

  logger.start();
  try {
    console.log(`Starting ${TASK_ID} (${environment})`);
    await runTask({ environment });
    logger.complete('success');
    console.log('Finished');
  } catch (error) {
    logger.complete('failed', error.message);
    console.error(`Failed: ${error.message}`);
    process.exitCode = 1;
  }
})();
