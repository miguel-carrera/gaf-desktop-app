const fs = require('node:fs');
const path = require('node:path');

const LIBRARY_ROOT = path.resolve(__dirname, '..', '..', '..');

function workFolder(environment, direction) {
  const env = environment === 'production' ? 'Production' : 'Test';
  return path.join(LIBRARY_ROOT, 'work', env, direction, 'InvoiceFileRenamer');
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

// invoices.csv is deliberately missing from the sample, so this task always fails.
async function runTask({ environment }) {
  const rows = readCsv(path.join(workFolder(environment, 'input'), 'invoices.csv'));
  const names = rows.map((r) => `${r.invoice_date}_${r.supplier}_${r.invoice_number}.pdf`);
  writeJson(environment, 'names.json', names);
}

module.exports = { runTask };
