/**
 * Keep STATUS in a task's task-definition.md in step with the task catalog.
 */

const fs = require('fs');

/**
 * Set STATUS in a task-definition.md. Accepts "STATUS: X" and "- **STATUS**: X" lines.
 * @returns {boolean} whether the file changed.
 */
function setTaskDefinitionStatus(taskDefPath, status) {
  const content = fs.readFileSync(taskDefPath, 'utf8');
  const updated = content
    .replace(/^STATUS:[^\r\n]*/m, 'STATUS: ' + status)
    .replace(/^(-\s*\*\*STATUS\*\*:)[^\r\n]*/m, '$1 ' + status);
  if (updated === content) return false;
  fs.writeFileSync(taskDefPath, updated, 'utf8');
  return true;
}

module.exports = { setTaskDefinitionStatus };
