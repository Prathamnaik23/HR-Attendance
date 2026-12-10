import { useEffect, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, CheckCircle2, Download } from "lucide-react";
import { api, AuthUser, AppConfig, addDays, csvDownloadUrl, deptLabel, lastCompletedWeek, subscribeSync, today } from "../api";

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

interface Props {
  user: AuthUser;
  config: AppConfig | null;
}

export default function Attendance({ user, config }: Props) {
  const initialDept = user.role === "HR_HEAD" ? "ALL" : user.department;
  const [dept, setDept] = useState(initialDept);
  const [week, setWeek] = useState(lastCompletedWeek());
  const [rows, setRows] = useState<any[]>([]);
  const [emps, setEmps] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [f, setF] = useState({ employeeId: "", date: today(), punchIn: "09:30", punchOut: "19:30", dayStatus: "" });

  useEffect(() => {
    setDept(user.role === "HR_HEAD" ? "ALL" : user.department);
  }, [user.id, user.role, user.department]);

  const load = () => api(`/attendance/grid?dept=${dept}&weekStart=${week}`).then(setRows).catch((e) => setMsg("Error: " + e.message));
  const loadEmps = () => api("/employees").then((e) => { setEmps(e); setF((x) => ({ ...x, employeeId: x.employeeId || String(e[0]?.id || "") })); }).catch((e) => setMsg("Error: " + e.message));

  useEffect(() => { load(); }, [dept, week]);
  useEffect(() => {
    loadEmps();
    return subscribeSync((topic) => {
      if (["attendance", "employees", "config"].includes(topic)) { load(); loadEmps(); }
    });
  }, [dept, week]);

  const submit = async () => {
    try {
      const r = await api("/attendance", {
        body: { ...f, employeeId: +f.employeeId, dayStatus: f.dayStatus || undefined },
      });
      setMsg(r.compOffCredit ? `Saved. +${r.compOffCredit} comp-off sent for manager approval.` : "Saved.");
      load();
    } catch (e: any) { setMsg("Error: " + e.message); }
  };
  const review = async (id: number, reviewed: boolean) => {
    try { await api(`/weekly/${id}/review`, { body: { reviewed } }); load(); }
    catch (e: any) { setMsg("Error: " + e.message); }
  };

  const deptButtons = user.role === "HR_HEAD"
    ? [{ code: "ALL", name: "All" }, ...(config?.departments || []).map((d) => ({ code: d.code, name: d.name }))]
    : [{ code: user.department, name: deptLabel(config, user.department) }];

  const canReview = user.role === "HR_HEAD" || user.role === "DEPT_HEAD";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 flex-wrap">
          {deptButtons.map((d) => (
            <button key={d.code} onClick={() => setDept(d.code)} className={`px-3 py-1.5 rounded-md text-sm border ${dept === d.code ? "bg-slate-900 text-white" : "bg-white"}`}>{d.name}</button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-sm flex-wrap">
          <button onClick={() => setWeek(addDays(week, -7))} className="p-1.5 border rounded bg-white"><ChevronLeft size={16} /></button>
          <span>Week {week} → {addDays(week, 6)}</span>
          <button onClick={() => setWeek(addDays(week, 7))} className="p-1.5 border rounded bg-white"><ChevronRight size={16} /></button>
          <a
            href={csvDownloadUrl(`/attendance/csv?dept=${dept}&weekStart=${week}`)}
            className="inline-flex items-center gap-1 border bg-white hover:bg-slate-50 px-3 py-1.5 rounded text-sm"
          >
            <Download size={14} /> Download CSV
          </a>
        </div>
      </div>

      <div className="bg-white rounded-xl border overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-left text-slate-600">
            <tr>
              <th className="p-3">Employee</th>
              {DAY.map((d, i) => <th key={d} className="p-3 text-center">{d}<div className="text-[10px] font-normal">{addDays(week, i).slice(5)}</div></th>)}
              <th className="p-3 text-center">Weekly Total</th><th className="p-3">HR Review</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.employee.id} className={`border-t ${r.flag ? "bg-red-50" : ""}`}>
                <td className="p-3">
                  <div className="font-medium">{r.employee.fullName}</div>
                  <div className="text-xs text-slate-500">{deptLabel(config, r.employee.department)}</div>
                  {r.flag && (
                    <span className="inline-flex items-center gap-1 mt-1 bg-red-100 text-red-700 px-2 py-0.5 rounded-full text-xs font-medium">
                      <AlertTriangle size={12} /> Shortfall: {r.total} / {r.target || 48} hrs (-{r.shortfall} hrs)
                    </span>
                  )}
                  {r.inProgress && <span className="block text-xs text-amber-600 mt-1">Week in progress</span>}
                </td>
                {r.days.map((d: any) => (
                  <td key={d.date} className={`p-3 text-center ${d.off ? "bg-slate-100 text-slate-400" : ""}`}>
                    {d.hours !== null && (d.hours > 0 || !d.status || d.status === "PRESENT") ? (
                      <div>
                        <span>{d.hours}</span>
                        {d.status && !["PRESENT", "WEEKLY_OFF", "HOLIDAY"].includes(d.status) && (
                          <div className="text-[10px] text-slate-500">{d.status}</div>
                        )}
                      </div>
                    ) : d.off ? "Off" : d.status ? <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">{d.status}</span> : "–"}
                  </td>
                ))}
                <td className={`p-3 text-center font-semibold ${r.flag ? "text-red-700" : ""}`}>{r.total}</td>
                <td className="p-3">
                  {r.flag && canReview && (
                    <button onClick={() => review(r.summaryId, !r.hrReviewed)} className={`text-xs px-2 py-1 rounded border ${r.hrReviewed ? "bg-green-100 text-green-700" : "bg-white"}`}>
                      {r.hrReviewed ? <span className="flex items-center gap-1"><CheckCircle2 size={12} />Reviewed</span> : "Mark reviewed"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Daily values are net hours (punch-out − punch-in − department lunch break). Shortfalls only raise a flag; they never reduce salary automatically.</p>

      <div className="bg-white rounded-xl border p-5">
        <h2 className="font-semibold mb-3">Log Punch In / Out</h2>
        <div className="flex flex-wrap gap-3 items-end">
          <label className="text-xs">Employee<select className="block border rounded p-2 text-sm" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>
            {emps.map((e) => <option key={e.id} value={e.id}>{e.empCode} – {e.fullName}</option>)}</select></label>
          <label className="text-xs">Date<input type="date" className="block border rounded p-2 text-sm" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="text-xs">Punch In<input type="time" className="block border rounded p-2 text-sm" value={f.punchIn} onChange={(e) => setF({ ...f, punchIn: e.target.value })} /></label>
          <label className="text-xs">Punch Out<input type="time" className="block border rounded p-2 text-sm" value={f.punchOut} onChange={(e) => setF({ ...f, punchOut: e.target.value })} /></label>
          <label className="text-xs">Status (optional)
            <select className="block border rounded p-2 text-sm" value={f.dayStatus} onChange={(e) => setF({ ...f, dayStatus: e.target.value })}>
              <option value="">Auto (Present / Holiday / Off)</option>
              {(config?.attendanceStatuses || []).map((st) => (
                <option key={st.code} value={st.code}>{st.label} ({st.code})</option>
              ))}
            </select>
          </label>
          <button onClick={submit} className="bg-slate-900 text-white px-4 py-2 rounded text-sm">Save</button>
        </div>
        {msg && <p className="text-sm mt-3">{msg}</p>}
      </div>
    </div>
  );
}
