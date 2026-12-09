import { useState } from "react";
import { Upload, Download, X, FileSpreadsheet, AlertCircle, CheckCircle2 } from "lucide-react";
import { api, csvDownloadUrl } from "../api";

interface Props {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

export default function CsvImportModal({ open, onClose, onImported }: Props) {
  const [kind, setKind] = useState<"employees" | "attendance">("employees");
  const [filename, setFilename] = useState("");
  const [csvText, setCsvText] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ imported: number; errors: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    setError("");
    setResult(null);
    if (!file) return;
    const ext = file.name.includes(".") ? "." + file.name.split(".").pop()!.toLowerCase() : "";
    if (ext !== ".csv") {
      setFilename("");
      setCsvText("");
      setError(`Invalid file format (${ext || "unknown"}). Only .csv files are accepted — Excel (.xlsx/.xls), PDF, and other formats are blocked.`);
      return;
    }
    const text = await file.text();
    setFilename(file.name);
    setCsvText(text);
  };

  const upload = async () => {
    if (!filename || !csvText) {
      setError("Please select a valid .csv file first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await api<{ imported: number; errors: string[] }>(`/import/${kind}`, {
        body: { filename, csvText },
      });
      setResult(r);
      onImported();
    } catch (e: any) {
      setError(e.message || "CSV import failed");
    } finally {
      setBusy(false);
    }
  };

  const resetAndClose = () => {
    setFilename("");
    setCsvText("");
    setError("");
    setResult(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true" aria-label="Bulk CSV Import">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={20} className="text-slate-700" />
            <h2 className="text-lg font-semibold">Bulk CSV Import (Strict .csv Only)</h2>
          </div>
          <button onClick={resetAndClose} className="p-1 rounded border hover:bg-slate-100" aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => { setKind("employees"); setFilename(""); setCsvText(""); setError(""); setResult(null); }}
            className={`flex-1 py-2 px-3 rounded-lg border text-sm font-medium ${kind === "employees" ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700"}`}
          >
            Employee Master Data (.csv)
          </button>
          <button
            onClick={() => { setKind("attendance"); setFilename(""); setCsvText(""); setError(""); setResult(null); }}
            className={`flex-1 py-2 px-3 rounded-lg border text-sm font-medium ${kind === "attendance" ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700"}`}
          >
            Biometric / Attendance Logs (.csv)
          </button>
        </div>

        <div className="bg-slate-50 border rounded-lg p-3 flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-600">
            Need the exact columns? Download a sample <b>.csv</b> template:
          </span>
          <a
            href={csvDownloadUrl(`/templates/${kind}.csv`)}
            className="inline-flex items-center gap-1 bg-white border px-2.5 py-1.5 rounded font-medium text-slate-800 hover:bg-slate-100 shrink-0"
          >
            <Download size={13} /> Sample CSV
          </a>
        </div>

        <label className="block border-2 border-dashed border-slate-300 rounded-xl p-6 text-center cursor-pointer hover:border-slate-500 transition-colors">
          <Upload size={24} className="mx-auto text-slate-400 mb-2" />
          <div className="text-sm font-medium text-slate-700">
            {filename ? `Selected: ${filename}` : "Choose a .csv file to upload"}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Only <code>.csv</code> files allowed (.xlsx, .xls, .pdf rejected)
          </div>
          <input
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </label>

        {error && (
          <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg text-xs">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <div className="bg-green-50 border border-green-200 text-green-800 p-3 rounded-lg text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <CheckCircle2 size={15} /> Imported {result.imported} row(s) successfully.
            </div>
            {result.errors.length > 0 && (
              <ul className="list-disc pl-5 text-amber-800 space-y-0.5 mt-1">
                {result.errors.map((err, i) => <li key={i}>{err}</li>)}
              </ul>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button onClick={resetAndClose} className="px-4 py-2 rounded-lg border text-sm">Close</button>
          <button
            onClick={upload}
            disabled={busy || !csvText}
            className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm disabled:opacity-50"
          >
            {busy ? "Importing…" : "Import CSV"}
          </button>
        </div>
      </div>
    </div>
  );
}

