import { useEffect, useState } from "react";
import { Users, ClipboardList, AlertTriangle, Download } from "lucide-react";
import { api, ActorState, AppConfig, csvDownloadUrl, deptLabel, subscribeSync } from "../api";

interface Props {
  actor: ActorState;
  config: AppConfig | null;
}

export default function Dashboard({ actor, config }: Props) {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const load = () => {
    setErr("");
    api("/dashboard").then(setD).catch((e) => setErr(e.message || "Failed to load dashboard"));
  };
  useEffect(() => {
    load();
    return subscribeSync((topic) => {
      if (["leaves", "attendance", "employees", "config", "dashboard"].includes(topic)) load();
    });
  }, [actor.role, actor.deptCode]);

  if (err) {
    return (
      <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl text-sm flex items-center justify-between gap-4">
        <span>Error loading dashboard: {err}</span>
        <button onClick={load} className="px-3 py-1.5 rounded bg-white border border-red-300 text-red-700 hover:bg-red-100 shrink-0">Retry</button>
      </div>
    );
  }
  if (!d) return <p>Loading…</p>;
  const Card = ({ icon: I, label, value, tone = "slate" }: any) => (
    <div className={`rounded-xl border p-5 bg-white ${tone === "red" ? "border-red-300 bg-red-50" : ""}`}>
      <div className={`flex items-center gap-2 text-sm ${tone === "red" ? "text-red-700" : "text-slate-500"}`}><I size={16} />{label}</div>
      <div className={`text-3xl font-bold mt-2 ${tone === "red" ? "text-red-700" : ""}`}>{value}</div>
    </div>
  );
  return (
    <div className="space-y-6">
      {actor.role === "DEPT_HEAD" && actor.deptCode && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 px-4 py-2.5 rounded-xl text-sm">
          Department Head View: showing employees, leave approvals, and 48-hr warnings for <b>{deptLabel(config, actor.deptCode)}</b> only.
        </div>
      )}

      <div className="grid gap-4 grid-cols-1 md:grid-cols-4">
        <Card icon={Users} label="Total Employees" value={d.totalEmployees} />
        <Card icon={ClipboardList} label="Pending Leave Approvals" value={d.pendingLeaves} />
        <Card icon={ClipboardList} label="Pending Comp-Off Approvals" value={d.pendingCompOff} />
        <Card icon={AlertTriangle} label="48-Hr Weekly Shortfall Warnings" value={d.warnings.length} tone="red" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="bg-white rounded-xl border p-5">
          <h2 className="font-semibold mb-3">Department Headcount</h2>
          {Object.entries(d.headcount).map(([k, v]: any) => (
            <div key={k} className="flex justify-between py-1.5 border-b last:border-0"><span>{deptLabel(config, k)}</span><b>{v}</b></div>
          ))}
        </div>
        <div className="bg-white rounded-xl border p-5">
          <div className="flex items-start justify-between gap-2 mb-1">
            <h2 className="font-semibold">⚠️ Shortfall Warnings</h2>
            <a
              href={csvDownloadUrl("/warnings/csv")}
              className="inline-flex items-center gap-1 border bg-white hover:bg-slate-50 px-2.5 py-1 rounded text-xs font-medium text-slate-700"
            >
              <Download size={13} /> Download CSV
            </a>
          </div>
          <p className="text-xs text-slate-500 mb-3">Last completed week starting {d.warningWeek}. No salary is deducted automatically – review manually.</p>
          {d.warnings.length === 0 && <p className="text-sm text-slate-500">No shortfalls 🎉</p>}
          {d.warnings.map((w: any) => (
            <div key={w.name} className="flex justify-between items-center py-1.5 border-b last:border-0 text-sm">
              <span>{w.name} <span className="text-slate-400">({deptLabel(config, w.dept)})</span></span>
              <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded-full text-xs font-medium">⚠️ {w.total} / {w.target || 48} hrs (-{w.shortfall})</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
