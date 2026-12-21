const fs = require('node:fs');
const path = require('node:path');

const LIBRARY_ROOT = path.resolve(__dirname, '..', '..', '..');

function workFolder(environment, direction) {
  const env = environment === 'production' ? 'Production' : 'Test';
  return path.join(LIBRARY_ROOT, 'work', env, direction, 'DailySalesSummary');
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
  const rows = readCsv(path.join(workFolder(environment, 'input'), 'sales.csv'));
  console.log(`Read ${rows.length} sales`);

  const totals = {};
  for (const row of rows) {
    const amount = Number(row.quantity) * Number(row.unit_price);
    if (!Number.isFinite(amount)) throw new Error(`Invalid number for product "${row.product}"`);
    totals[row.product] = Math.round(((totals[row.product] ?? 0) + amount) * 100) / 100;
  }
  writeJson(environment, 'summary.json', totals);
}

module.exports = { runTask };
