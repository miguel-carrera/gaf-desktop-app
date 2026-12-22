/**
 * Read a task's task-definition.md, and keep its STATUS in step with the task catalog.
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

/**
 * Read one value, such as VERSION, from a task-definition.md.
 * @returns {string | undefined} undefined when the file or the value is missing.
 */
function readTaskDefinitionField(taskDefPath, field) {
  if (!fs.existsSync(taskDefPath)) return undefined;
  const content = fs.readFileSync(taskDefPath, 'utf8');
  const match = content.match(new RegExp('^(?:-\\s*\\*\\*' + field + '\\*\\*|' + field + '):[ \\t]*([^\\r\\n]*)', 'm'));
  return match?.[1].trim() || undefined;
}

/** VERSION with three parts, as in the catalog: 1.0 becomes 1.0.0. */
function readTaskDefinitionVersion(taskDefPath) {
  const version = readTaskDefinitionField(taskDefPath, 'VERSION');
  if (!version || !/^\d+(\.\d+){0,2}$/.test(version)) return version;
  return [...version.split('.'), '0', '0'].slice(0, 3).join('.');
}

module.exports = { setTaskDefinitionStatus, readTaskDefinitionField, readTaskDefinitionVersion };
