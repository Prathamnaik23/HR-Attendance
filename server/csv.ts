/** RFC-4180 CSV parser & serializer with strict .csv validation. */

export function assertCsvFilename(filename?: string) {
  const name = (filename || "").trim();
  const ext = name.includes(".") ? "." + name.split(".").pop()!.toLowerCase() : "";
  if (ext !== ".csv") {
    throw new Error(`Invalid file format${ext ? ` (${ext})` : ""}. Only .csv files are allowed.`);
  }
}

export function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const clean = text.replace(/^\uFEFF/, ""); // strip UTF-8 BOM
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { field += '"'; i++; }
        else { inQuotes = false; }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((c) => c !== "")) records.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c !== "")) records.push(row);
  }
  if (records.length === 0) throw new Error("CSV file is empty.");
  const headers = records[0].map((h) => h.trim());
  const rows = records.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => { obj[h] = vals[idx] ?? ""; });
    return obj;
  });
  return { headers, rows };
}

function escapeCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  // Mitigate spreadsheet formula injection and quote commas/quotes/newlines
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join("\n");
}

