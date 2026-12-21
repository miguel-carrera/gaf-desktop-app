# ⚠️ INCIDENT_REPORT: [TASK_ID]

**TEMPLATE:** Copy and fill for each incident. SEVERITY values: see `schemas/allowed-values.md`.

## 1. INCIDENT_METADATA
- **TIMESTAMP**: [ISO-8601]
- **AUTOMATION_ID**: [Link to automation-library]
- **SEVERITY**: [LOW | MEDIUM | HIGH | CRITICAL] — use only these values; see `schemas/allowed-values.md`.

## 2. ERROR_CONTEXT
- **ERROR_MESSAGE**: [Raw stack trace or error string]
- **LAST_SUCCESSFUL_ENTITY**: [e.g., Successfully read 'my_table', failed writing 'S3']
- **INPUT_PAYLOAD_SNAPSHOT**: 
  ```json
  [Insert snippet of data being processed at time of failure]