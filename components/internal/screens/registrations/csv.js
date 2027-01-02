// Minimal client-side CSV export. Builds a CSV string from an array of header
// keys + rows and triggers a browser download. Used by the RSVPs and Dietary &
// Accessibility screens for catering/venue ops handoffs.

function escapeCell(value) {
  let s = value === null || value === undefined ? "" : String(value);
  // A guest's answer must not run as a spreadsheet formula; phone numbers and amounts stay as they are.
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().-]+$/.test(s)) s = `'${s}`;
  // Quote when the cell contains a comma, quote, or newline; double inner quotes.
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function downloadFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// columns: [{ header, value(row) }]. filename: e.g. "registrations.csv".
export function downloadCsv(columns, rows, filename) {
  if (typeof window === "undefined") return;
  const head = columns.map((c) => escapeCell(c.header)).join(",");
  const body = rows
    .map((row) => columns.map((c) => escapeCell(c.value(row))).join(","))
    .join("\n");
  // The mark in front tells Excel the file is UTF-8, so accents and "×" stay readable.
  downloadFile(filename, `\ufeff${head}\n${body}`, "text/csv;charset=utf-8;");
}
