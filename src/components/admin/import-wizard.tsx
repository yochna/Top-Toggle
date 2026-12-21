"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { downloadCsv, mapHeaders, readTable, toRecords, type ImportColumn } from "@/lib/import/table";

export type ImportRowResult = { row: number; status: "ok" | "error" | "duplicate"; messages: string[] };
export type ImportReport = { total: number; valid: number; errors: number; duplicates: number; created: number; rows: ImportRowResult[] };
type ImportAction = (rows: Record<string, string>[], commit: boolean) => Promise<{ ok: true; data?: ImportReport; message?: string } | { ok: false; error: string }>;

const MAX_BYTES = 5 * 1024 * 1024;

export function ImportWizard({
  columns,
  sample,
  entity,
  templateName,
  action,
  doneHref,
  maxRows,
}: {
  columns: readonly ImportColumn[];
  sample: string[][];
  entity: string;
  templateName: string;
  action: ImportAction;
  doneHref: string;
  maxRows: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [records, setRecords] = useState<Record<string, string>[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [done, setDone] = useState<ImportReport | null>(null);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [pending, start] = useTransition();

  function reset() {
    setFileName(null);
    setRecords([]);
    setProblem(null);
    setIgnored([]);
    setReport(null);
    setDone(null);
    if (input.current) input.current.value = "";
  }

  async function onFile(file: File) {
    reset();
    setFileName(file.name);
    if (file.size > MAX_BYTES) return setProblem("That file is larger than 5 MB. Split it into smaller files.");
    let table: string[][];
    try {
      table = await readTable(file);
    } catch (e) {
      return setProblem(e instanceof Error ? e.message : "We couldn't read that file.");
    }
    const headerIdx = table.findIndex((r) => r.some((c) => c.trim()));
    if (headerIdx < 0) return setProblem("The file is empty.");
    const { map, missing, unknown } = mapHeaders(table[headerIdx], columns);
    if (missing.length) return setProblem(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Download the template to see the expected headings.`);
    const recs = toRecords(table.slice(headerIdx + 1), map);
    if (!recs.length) return setProblem("The file has headings but no data rows.");
    if (recs.length > maxRows) return setProblem(`The file has ${recs.length} rows. Import at most ${maxRows} at a time.`);
    setIgnored(unknown);
    setRecords(recs);
    start(async () => {
      const r = await action(recs, false);
      if (!r.ok) return setProblem(r.error);
      setReport(r.data ?? null);
    });
  }

  function commit() {
    start(async () => {
      const r = await action(records, true);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setDone(r.data ?? null);
      toast.success(r.message ?? "Import complete.");
    });
  }

  function downloadReport(rep: ImportReport) {
    const keys = columns.map((c) => c.key);
    downloadCsv(`${templateName}-report.csv`, [
      ["Row", "Result", "Details", ...columns.map((c) => c.label)],
      ...rep.rows.map((r) => [r.row + 1, r.status === "ok" ? (done ? "Imported" : "Ready") : r.status === "duplicate" ? "Skipped (duplicate)" : "Error", r.messages.join("; "), ...keys.map((k) => records[r.row - 1]?.[k] ?? "")]),
    ]);
  }

  const shown = report ? report.rows.filter((r) => !onlyIssues || r.status !== "ok") : [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>1. Prepare your file</CardTitle>
          <CardDescription>
            CSV or Excel (.xlsx), first row as headings. Columns: {columns.map((c) => `${c.label}${c.required ? "" : " (optional)"}`).join(", ")}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => downloadCsv(`${templateName}-template.csv`, [columns.map((c) => c.label), ...sample])}>
            <Download />Download template
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Upload and check</CardTitle>
          <CardDescription>Nothing is saved until you confirm. Every row is checked against your society first.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center hover:border-primary/50"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) onFile(f);
            }}
          >
            <FileSpreadsheet className="h-8 w-8 text-muted-foreground" />
            <span className="font-medium">{fileName ?? "Choose a file or drop it here"}</span>
            <span className="text-xs text-muted-foreground">.csv or .xlsx · up to 5 MB · {maxRows.toLocaleString("en-IN")} rows</span>
            <input
              ref={input}
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              data-testid="import-file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
              }}
            />
          </label>
          {pending && !report && <p className="text-sm text-muted-foreground">Checking {records.length} rows…</p>}
          {problem && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />{problem}
            </div>
          )}
          {ignored.length > 0 && <p className="text-xs text-muted-foreground">Ignored columns: {ignored.join(", ")}</p>}
        </CardContent>
      </Card>

      {report && (
        <Card>
          <CardHeader>
            <CardTitle>3. Review</CardTitle>
            <div className="flex flex-wrap gap-2 pt-1 text-sm" data-testid="import-summary">
              <Badge tone="neutral">{report.total} rows</Badge>
              <Badge tone="green">{report.valid} ready</Badge>
              {report.duplicates > 0 && <Badge tone="amber">{report.duplicates} duplicate{report.duplicates === 1 ? "" : "s"} skipped</Badge>}
              {report.errors > 0 && <Badge tone="red">{report.errors} with errors</Badge>}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} />
                Show only rows with problems
              </label>
              <Button variant="ghost" size="sm" className="ml-auto" onClick={() => downloadReport(done ?? report)}><Download />Download report</Button>
            </div>
            <div className="max-h-[420px] overflow-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-background text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Status</th>
                    {columns.slice(0, 4).map((c) => <th key={c.key} className="px-3 py-2">{c.label}</th>)}
                    <th className="px-3 py-2">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {shown.slice(0, 500).map((r) => (
                    <tr key={r.row}>
                      <td className="px-3 py-2 tabular text-muted-foreground">{r.row + 1}</td>
                      <td className="px-3 py-2">
                        {r.status === "ok" ? <CheckCircle2 className="h-4 w-4 text-primary" aria-label="Ready" /> : r.status === "duplicate" ? <AlertTriangle className="h-4 w-4 text-amber-600" aria-label="Duplicate" /> : <XCircle className="h-4 w-4 text-destructive" aria-label="Error" />}
                      </td>
                      {columns.slice(0, 4).map((c) => <td key={c.key} className="max-w-[180px] truncate px-3 py-2">{records[r.row - 1]?.[c.key]}</td>)}
                      <td className="px-3 py-2 text-xs text-muted-foreground">{r.messages.join("; ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shown.length > 500 && <p className="px-3 py-2 text-xs text-muted-foreground">Showing the first 500 rows. Download the report for all of them.</p>}
            </div>
            {done ? (
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-secondary px-4 py-3 text-sm text-secondary-foreground" data-testid="import-done">
                <CheckCircle2 className="h-4 w-4" />Imported {done.created} {entity}{done.created === 1 ? "" : "s"}.
                <div className="ml-auto flex gap-2">
                  <Button variant="outline" size="sm" onClick={reset}><Upload />Import another file</Button>
                  <Button size="sm" asChild><Link href={doneHref}>Done</Link></Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={commit} loading={pending} disabled={!report.valid}>
                  Import {report.valid} {entity}{report.valid === 1 ? "" : "s"}
                </Button>
                {report.valid < report.total && <span className="text-xs text-muted-foreground">Rows with errors or duplicates are skipped. Fix them in your file and import again.</span>}
                <Button variant="ghost" onClick={reset} className="ml-auto">Start over</Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
