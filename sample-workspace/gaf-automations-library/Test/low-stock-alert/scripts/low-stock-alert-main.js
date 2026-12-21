const fs = require('node:fs');
const path = require('node:path');

const LIBRARY_ROOT = path.resolve(__dirname, '..', '..', '..');

function workFolder(environment, direction) {
  const env = environment === 'production' ? 'Production' : 'Test';
  return path.join(LIBRARY_ROOT, 'work', env, direction, 'LowStockAlert');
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

async function runTask({ environment }) {
  const rows = readCsv(path.join(workFolder(environment, 'input'), 'stock.csv'));
  const low = rows.filter((row) => Number(row.quantity) < Number(row.minimum));
  console.log(`${low.length} of ${rows.length} products are below their minimum`);
  writeJson(environment, 'alerts.json', low);
}

module.exports = { runTask };
