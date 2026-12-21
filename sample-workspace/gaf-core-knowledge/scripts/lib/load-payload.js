const path = require('path');
const fs = require('fs');

function loadJsonPayload(inputPath) {
  const absPath = path.isAbsolute(inputPath) ? inputPath : path.resolve(process.cwd(), inputPath);
  if (!fs.existsSync(absPath)) {
    throw new Error('Payload file not found: ' + absPath);
  }
  const raw = fs.readFileSync(absPath, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error('Invalid JSON in payload file: ' + e.message);
  }
}

module.exports = { loadJsonPayload };
