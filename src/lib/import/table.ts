/**
 * Spreadsheet helpers shared by CSV/XLSX imports. Parsing happens in the
 * browser; every row is validated again on the server before anything is
 * written.
 */
export type ImportColumn = { key: string; label: string; required: boolean; aliases: readonly string[] };

const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9/]+/g, " ").trim();

export async function readTable(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    const data = await readSheet(file);
    return data.map((row) =>
      row.map((c) => {
        if (c === null || c === undefined) return "";
        if (c instanceof Date) return c.toISOString().slice(0, 10);
        return String(c);
      }),
    );
  }
  if (name.endsWith(".csv") || file.type === "text/csv") {
    const Papa = (await import("papaparse")).default;
    const text = await file.text();
    const res = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
    if (res.errors.length && !res.data.length) throw new Error(res.errors[0].message);
    return res.data.map((r) => r.map((c) => (c ?? "").toString()));
  }
  throw new Error("Upload a .csv or .xlsx file.");
}

/** Matches header cells to known columns. Returns column key -> index. */
export function mapHeaders(header: string[], columns: readonly ImportColumn[]) {
  const map: Record<string, number> = {};
  const used = new Set<number>();
  for (const col of columns) {
    const names = [col.key, col.label, ...col.aliases].map(norm);
    const idx = header.findIndex((h, i) => !used.has(i) && names.includes(norm(h)));
    if (idx >= 0) {
      map[col.key] = idx;
      used.add(idx);
    }
  }
  const missing = columns.filter((c) => c.required && map[c.key] === undefined).map((c) => c.label);
  const unknown = header.filter((h, i) => h.trim() && !used.has(i));
  return { map, missing, unknown };
}

export function toRecords(rows: string[][], map: Record<string, number>) {
  return rows
    .filter((r) => r.some((c) => c.trim()))
    .map((r) => Object.fromEntries(Object.entries(map).map(([k, i]) => [k, (r[i] ?? "").trim()])));
}

export function toCsv(rows: (string | number | null | undefined)[][]) {
  return rows
    .map((r) =>
      r
        .map((c) => {
          const s = c === null || c === undefined ? "" : String(c);
          // Neutralise spreadsheet formula injection.
          const risky = /^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-]?[\d\s().-]+$/.test(s));
          const safe = risky ? `'${s}` : s;
          return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(","),
    )
    .join("\r\n");
}

export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const blob = new Blob(["\ufeff" + toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
