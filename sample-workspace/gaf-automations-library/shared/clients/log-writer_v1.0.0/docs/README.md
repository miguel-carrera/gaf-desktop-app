# Log Writer Client

Writes automation run logs to configurable directories with the format `{task_id}_{timestamp}.json`.

## Configuration

Copy `config.example.json` to `config.json` and set the log paths for each environment:

```json
{
  "logsPath": {
    "test": "Logs/Test",
    "production": "Logs/Production"
  }
}
```

Paths can be relative (resolved from the library root) or absolute.

## Usage

```javascript
import { createLogWriter } from '../shared/clients/log-writer/scripts/index.js';

const logger = createLogWriter({
  taskId: 'my-task',
  taskName: 'My Task',
  agentId: 'agent-1',
  environment: 'test',  // or 'production'
});

logger.start();
try {
  // ... do work
  logger.complete('success');
} catch (err) {
  logger.complete('failed', err.message);
}
```

## Status values

- `running` — Task started
- `success` — Task completed without error
- `failed` — Task ended with an error (include `error_message`)

See `schemas/allowed-values.md` in the core-knowledge repository.
