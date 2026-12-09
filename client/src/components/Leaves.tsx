import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { api, ActorState, AppConfig, csvDownloadUrl, deptLabel, subscribeSync, today } from "../api";

interface Props {
  actor: ActorState;
  config: AppConfig | null;
}

export default function Leaves({ actor, config }: Props) {
  const [bal, setBal] = useState<any[]>([]);
  const [reqs, setReqs] = useState<any[]>([]);
  const [remarks, setRemarks] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState("");
  const [f, setF] = useState({ employeeId: "", type: "CL", fromDate: today(), toDate: today(), reason: "" });

  const load = async () => {
    try {
      const b = await api("/balances"); setBal(b);
      setReqs(await api("/leaves"));
      setF((x) => (x.employeeId && b.some((r: any) => String(r.employee.id) === x.employeeId) ? x : { ...x, employeeId: String(b[0]?.employee.id || "") }));
    } catch (e: any) { setMsg("Error: " + e.message); }
  };

  useEffect(() => {
    load();
    return subscribeSync((topic) => {
      if (["leaves", "config", "employees"].includes(topic)) load();
    });
  }, [actor.role, actor.deptCode]);

  const apply = async () => {
    try { await api("/leaves", { body: { ...f, employeeId: +f.employeeId } }); setMsg("Leave application submitted."); load(); }
    catch (e: any) { setMsg("Error: " + e.message); }
  };
  const decide = async (id: number, approve: boolean) => {
    try {
      await api(`/leaves/${id}/decision`, { body: { approve, remark: remarks[id] || "" } });
      setMsg(approve ? "Request approved and synced with leave ledger & payroll." : "Request declined and synced.");
      load();
    } catch (e: any) { setMsg("Error: " + e.message); }
  };

  const leaveTypeLabel = (code: string) => {
    if (code === "COMP_EARN") return "Comp Off (earned)";
    if (code === "COMP_OFF") return "Comp Off (use)";
    return config?.leaveTypes.find((t) => t.code === code)?.name || code;
  };

  const customLeaveTypes = (config?.leaveTypes || []).filter((t) => !["SL", "CL", "PL", "COMP_OFF"].includes(t.code));
  const slQuota = config?.leaveTypes.find((t) => t.code === "SL")?.annualQuota ?? 7;
  const clQuota = config?.leaveTypes.find((t) => t.code === "CL")?.annualQuota ?? 7;
  const plQuota = config?.leaveTypes.find((t) => t.code === "PL")?.annualQuota ?? 18;
  const totalAnnual = slQuota + clQuota + plQuota + customLeaveTypes.reduce((s, t) => s + t.annualQuota, 0);

  return (
    <div className="space-y-6">
      {msg && <div className="bg-amber-50 border border-amber-200 text-amber-800 p-3 rounded text-sm">{msg}</div>}

      <div className="bg-white rounded-xl border p-5">
        <h2 className="font-semibold mb-3">Apply for Leave</h2>
        <div className="flex flex-wrap gap-3 items-end">
          <label className="text-xs">Employee<select className="block border rounded p-2 text-sm" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>
            {bal.map((b) => <option key={b.employee.id} value={b.employee.id}>{b.employee.empCode} – {b.employee.fullName}</option>)}</select></label>
          <label className="text-xs">Type<select className="block border rounded p-2 text-sm" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            {(config?.leaveTypes || [
              { code: "SL", name: "Sick Leave" },
              { code: "CL", name: "Casual Leave" },
              { code: "PL", name: "Paid Leave" },
              { code: "COMP_OFF", name: "Comp Off" },
            ]).map((t) => <option key={t.code} value={t.code}>{t.code === "COMP_OFF" ? "Comp Off (use)" : t.name}</option>)}
          </select></label>
          <label className="text-xs">From<input type="date" className="block border rounded p-2 text-sm" value={f.fromDate} onChange={(e) => setF({ ...f, fromDate: e.target.value })} /></label>
          <label className="text-xs">To<input type="date" className="block border rounded p-2 text-sm" value={f.toDate} onChange={(e) => setF({ ...f, toDate: e.target.value })} /></label>
          <label className="text-xs">Reason<input className="block border rounded p-2 text-sm" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
          <button onClick={apply} className="bg-slate-900 text-white px-4 py-2 rounded text-sm">Submit</button>
        </div>
      </div>

      <div className="bg-white rounded-xl border overflow-x-auto">
        <div className="flex items-center justify-between p-4 pb-2 gap-3 flex-wrap">
          <div>
            <h2 className="font-semibold">Approvals Queue</h2>
            <p className="text-xs text-slate-500">
              {actor.role === "DEPT_HEAD" && actor.deptCode
                ? `Department Head authority active for ${deptLabel(config, actor.deptCode)} (Approve / Decline with optional remark)`
                : "HR Admin & Department Head approvals sync in real time with Leave Ledger and Payroll."}
            </p>
          </div>
          <a
            href={csvDownloadUrl("/leaves/csv")}
            className="inline-flex items-center gap-1 border bg-white hover:bg-slate-50 px-3 py-1.5 rounded text-xs font-medium"
          >
            <Download size={13} /> Download CSV
          </a>
        </div>
        <table className="w-full text-sm mt-1">
          <thead className="bg-slate-100 text-left">
            <tr>
              <th className="p-3">Employee</th>
              <th className="p-3">Type</th>
              <th className="p-3">Dates</th>
              <th className="p-3">Days</th>
              <th className="p-3">Reason</th>
              <th className="p-3">Status</th>
              <th className="p-3">Remark / Action</th>
            </tr>
          </thead>
          <tbody>
            {reqs.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="p-3">
                  <div>{r.employee.fullName}</div>
                  <div className="text-xs text-slate-400">{deptLabel(config, r.employee.department)}</div>
                </td>
                <td className="p-3">{leaveTypeLabel(r.type)}</td>
                <td className="p-3">{r.fromDate}{r.toDate !== r.fromDate && ` → ${r.toDate}`}</td>
                <td className="p-3">{r.days}</td>
                <td className="p-3 text-slate-500">{r.reason}</td>
                <td className="p-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs ${r.status === "APPROVED" ? "bg-green-100 text-green-700" : r.status === "REJECTED" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>
                    {r.status}
                  </span>
                </td>
                <td className="p-3 whitespace-nowrap">
                  {r.status === "PENDING" ? (
                    <div className="flex items-center gap-2">
                      <input
                        className="border rounded px-2 py-1 text-xs w-36"
                        placeholder="Optional remark"
                        value={remarks[r.id] || ""}
                        onChange={(e) => setRemarks({ ...remarks, [r.id]: e.target.value })}
                      />
                      <button onClick={() => decide(r.id, true)} className="text-xs bg-green-600 text-white px-2.5 py-1 rounded">Approve</button>
                      <button onClick={() => decide(r.id, false)} className="text-xs bg-white border border-red-200 text-red-700 px-2.5 py-1 rounded">Decline</button>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500">
                      {r.decidedBy && <span>{r.decidedBy}</span>}
                      {r.decisionRemark && <span className="block italic">“{r.decisionRemark}”</span>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-white rounded-xl border overflow-x-auto">
        <h2 className="font-semibold p-4 pb-0">Live Leave Balances ({totalAnnual} days/yr)</h2>
        <table className="w-full text-sm mt-2">
          <thead className="bg-slate-100 text-left">
            <tr>
              <th className="p-3">Employee</th>
              <th className="p-3">Dept</th>
              <th className="p-3">SL /{slQuota}</th>
              <th className="p-3">CL /{clQuota}</th>
              <th className="p-3">PL /{plQuota}</th>
              {customLeaveTypes.map((lt) => <th key={lt.code} className="p-3">{lt.code} /{lt.annualQuota}</th>)}
              <th className="p-3">Comp Off</th>
            </tr>
          </thead>
          <tbody>
            {bal.map(({ employee: e, balance: b }) => (
              <tr key={e.id} className="border-t">
                <td className="p-3">{e.fullName}</td>
                <td className="p-3">{deptLabel(config, e.department)}</td>
                <td className="p-3">{b.sickLeaveRemaining}</td>
                <td className="p-3">{b.casualLeaveRemaining}</td>
                <td className="p-3">{b.paidLeaveRemaining}</td>
                {customLeaveTypes.map((lt) => <td key={lt.code} className="p-3">{b.customBalances?.[lt.code] ?? lt.annualQuota}</td>)}
                <td className="p-3 font-semibold">{b.compOffBalance}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
