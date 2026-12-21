/** Counts the rows in CSV text, not including the header. */
export function countRows(csv) {
  return csv.trim().split(/\r?\n/).length - 1;
}
