const fs = require('node:fs');
const path = require('node:path');

const LIBRARY_ROOT = path.resolve(__dirname, '..', '..', '..');

function workFolder(environment, direction) {
  const env = environment === 'production' ? 'Production' : 'Test';
  return path.join(LIBRARY_ROOT, 'work', env, direction, 'WeeklyReturnsReport');
}

function readCsv(file) {
  if (!fs.existsSync(file)) throw new Error(`Input file not found: ${path.basename(file)}`);
  const [header, ...rows] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const columns = header.split(',');
  return rows.map((row) => {
    const values = row.split(',');
    return Object.fromEntries(columns.map((column, i) => [column, values[i]]));
  });
}

function writeJson(environment, name, data) {
  const folder = workFolder(environment, 'output');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, name), JSON.stringify(data, null, 2) + '\n');
  console.log(`Wrote ${name}`);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runTask({ environment }) {
  const rows = readCsv(path.join(workFolder(environment, 'input'), 'returns.csv'));

  // Deliberately slow, so the Console has a long run to show and stop.
  const counts = {};
  for (const [i, row] of rows.entries()) {
    await wait(5000);
    const key = `${row.product}: ${row.reason}`;
    counts[key] = (counts[key] ?? 0) + 1;
    console.log(`Processed return ${i + 1} of ${rows.length}`);
  }
  writeJson(environment, 'returns.json', counts);
}

module.exports = { runTask };
