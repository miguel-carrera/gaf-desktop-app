// Invoice File Renamer entrypoint. Internal modules live in scripts/.
const path = require('node:path');
const { runTask } = require('./scripts/invoice-file-renamer-main');

const TASK_ID = 'invoice-file-renamer';
const environment =
  path.basename(path.dirname(__dirname)) === 'Production' ? 'production' : 'test';

(async () => {
  const { createLogWriter } = await import('../../shared/clients/log-writer_v1.0.0/scripts/index.js');
  const logger = createLogWriter({
    taskId: TASK_ID,
    taskName: 'Invoice File Renamer',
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
