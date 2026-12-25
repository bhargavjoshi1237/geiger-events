// CSV text from plain rows, for downloads and for the file behind an emailed report. Pure.

function cell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  // Something a guest typed must not run as a spreadsheet formula; numbers stay numbers.
  if (/^[=+\-@\t\r]/.test(text) && !/^[+-]?[\d\s().,-]+$/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// One line per row; the first row's keys are the headings.
export function csvText(rows) {
  if (!rows?.length) return "";
  const heads = Object.keys(rows[0]);
  return [heads.map(cell).join(","), ...rows.map((row) => heads.map((h) => cell(row[h])).join(","))].join("\r\n");
}
