// Low Stock Alert entrypoint. Internal modules live in scripts/.
const path = require('node:path');
const { runTask } = require('./scripts/low-stock-alert-main');

const TASK_ID = 'low-stock-alert';

function readOption(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? undefined : process.argv[index + 1];
}

const environment =
  path.basename(path.dirname(__dirname)) === 'Production' ? 'production' : 'test';

(async () => {
  const { createLogWriter } = await import('../../shared/clients/log-writer_v1.0.0/scripts/index.js');
  const logger = createLogWriter({
    taskId: TASK_ID,
    taskName: 'Low Stock Alert',
    agentId: 'sample-runner',
    environment,
  });

  logger.start();
  try {
    console.log(`Starting ${TASK_ID} (${environment})`);
    await runTask({ environment, show: readOption('show'), date: readOption('date') });
    logger.complete('success');
    console.log('Finished');
  } catch (error) {
    logger.complete('failed', error.message);
    console.error(`Failed: ${error.message}`);
    process.exitCode = 1;
  }
})();
