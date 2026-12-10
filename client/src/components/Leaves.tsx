import { useEffect, useState } from "react";
import { Download, X, AlertCircle } from "lucide-react";
import { api, AuthUser, AppConfig, csvDownloadUrl, deptLabel, subscribeSync, today } from "../api";

interface Props {
  user: AuthUser;
  config: AppConfig | null;
}

export default function Leaves({ user, config }: Props) {
  const [bal, setBal] = useState<any[]>([]);
  const [reqs, setReqs] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [f, setF] = useState({ employeeId: "", type: "CL", fromDate: today(), toDate: today(), reason: "" });

  // Mandatory Decline Reason modal state
  const [declineTarget, setDeclineTarget] = useState<any | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [declineErr, setDeclineErr] = useState("");
  const [deciding, setDeciding] = useState(false);

  const canApprove = user.role === "HR_HEAD" || user.role === "DEPT_HEAD";

  const load = async () => {
    try {
      const b = await api("/balances"); setBal(b);
      setReqs(await api("/leaves"));
      setF((x) => (x.employeeId && b.some((r: any) => String(r.employee.id) === x.employeeId) ? x : { ...x, employeeId: String(b[0]?.employee.id || "") }));
    } catch (e: any) { setErr(e.message || "Failed to load leaves"); }
  };

  useEffect(() => {
    load();
    return subscribeSync((topic) => {
      if (["leaves", "config", "employees"].includes(topic)) load();
    });
  }, [user.id]);

  const trimmedReason = f.reason.trim();
  const isReasonValid = trimmedReason.length >= 10;

  const apply = async () => {
    setErr("");
    setMsg("");
    if (!isReasonValid) {
      setErr("Leave reason is mandatory (minimum 10 characters).");
      return;
    }
    try {
      await api("/leaves", { body: { ...f, employeeId: +f.employeeId, reason: trimmedReason } });
      setMsg("Leave application submitted.");
      setF((prev) => ({ ...prev, reason: "" }));
      load();
    } catch (e: any) {
      setErr(e.message || "Failed to submit leave");
    }
  };

  const approve = async (id: number) => {
    setErr("");
    setMsg("");
    try {
      await api(`/leaves/${id}/decision`, { body: { approve: true } });
      setMsg("Request approved and synced with leave ledger, attendance calendar & payroll.");
      load();
    } catch (e: any) {
      setErr(e.message || "Approval failed");
    }
  };

  const submitDecline = async () => {
    if (!declineTarget) return;
    const clean = declineReason.trim();
    if (clean.length < 10) {
      setDeclineErr("Rejection reason is required (minimum 10 characters).");
      return;
    }
    setDeciding(true);
    setDeclineErr("");
    try {
      await api(`/leaves/${declineTarget.id}/decision`, {
        body: { approve: false, declineReason: clean },
      });
      setDeclineTarget(null);
      setDeclineReason("");
      setMsg("Request declined with reason and logged for HR audit.");
      load();
    } catch (e: any) {
      setDeclineErr(e.message || "Failed to decline request");
    } finally {
      setDeciding(false);
    }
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
      {msg && <div className="bg-green-50 border border-green-200 text-green-800 p-3 rounded text-sm">{msg}</div>}
      {err && <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded text-sm">{err}</div>}

      <div className="bg-white rounded-xl border p-5 space-y-3">
        <h2 className="font-semibold">Apply for Leave</h2>
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4 items-end">
          <label className="text-xs">Employee
            <select className="block w-full border rounded p-2 text-sm" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>
              {bal.map((b) => <option key={b.employee.id} value={b.employee.id}>{b.employee.empCode} – {b.employee.fullName}</option>)}
            </select>
          </label>
          <label className="text-xs">Type
            <select className="block w-full border rounded p-2 text-sm" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
              {(config?.leaveTypes || [
                { code: "SL", name: "Sick Leave" },
                { code: "CL", name: "Casual Leave" },
                { code: "PL", name: "Paid Leave" },
                { code: "COMP_OFF", name: "Comp Off" },
              ]).map((t) => <option key={t.code} value={t.code}>{t.code === "COMP_OFF" ? "Comp Off (use)" : t.name}</option>)}
            </select>
          </label>
          <label className="text-xs">From<input type="date" className="block w-full border rounded p-2 text-sm" value={f.fromDate} onChange={(e) => setF({ ...f, fromDate: e.target.value })} /></label>
          <label className="text-xs">To<input type="date" className="block w-full border rounded p-2 text-sm" value={f.toDate} onChange={(e) => setF({ ...f, toDate: e.target.value })} /></label>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-medium text-slate-700">Reason <span className="text-red-600">*</span> (mandatory, min 10 characters)</span>
            <span className={isReasonValid ? "text-green-700" : "text-slate-400"}>{trimmedReason.length} / 10 chars</span>
          </div>
          <input
            required
            minLength={10}
            className="block w-full border rounded p-2 text-sm"
            placeholder="Describe the reason for your leave (at least 10 characters)…"
            value={f.reason}
            onChange={(e) => setF({ ...f, reason: e.target.value })}
          />
          {f.reason.length > 0 && !isReasonValid && (
            <p className="text-xs text-red-600 mt-1">Please enter at least 10 non-whitespace characters.</p>
          )}
        </div>

        <button
          onClick={apply}
          disabled={!isReasonValid}
          className="bg-slate-900 text-white px-4 py-2 rounded text-sm disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Submit Leave Request
        </button>
      </div>

      <div className="bg-white rounded-xl border overflow-x-auto">
        <div className="flex items-center justify-between p-4 pb-2 gap-3 flex-wrap">
          <div>
            <h2 className="font-semibold">Approvals Queue</h2>
            <p className="text-xs text-slate-500">
              {user.role === "DEPT_HEAD"
                ? `Department Head queue for ${deptLabel(config, user.department)} — Declining requires a written reason (min 10 chars).`
                : user.role === "HR_HEAD"
                  ? "All-department queue — Approvals sync immediately with Leave Balances, Attendance Calendar, and Payroll."
                  : "Your submitted leave & comp-off requests."}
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
              <th className="p-3">Request Reason</th>
              <th className="p-3">Status</th>
              <th className="p-3">Decision / Action</th>
            </tr>
          </thead>
          <tbody>
            {reqs.map((r) => (
              <tr key={r.id} className="border-t align-top">
                <td className="p-3">
                  <div>{r.employee.fullName}</div>
                  <div className="text-xs text-slate-400">{deptLabel(config, r.employee.department)}</div>
                </td>
                <td className="p-3">{leaveTypeLabel(r.type)}</td>
                <td className="p-3 whitespace-nowrap">{r.fromDate}{r.toDate !== r.fromDate && ` → ${r.toDate}`}</td>
                <td className="p-3">{r.days}</td>
                <td className="p-3 max-w-xs text-slate-600">{r.reason}</td>
                <td className="p-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${r.status === "APPROVED" ? "bg-green-100 text-green-700" : r.status === "DECLINED" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>
                    {r.status}
                  </span>
                </td>
                <td className="p-3 whitespace-nowrap">
                  {r.status === "PENDING" && canApprove ? (
                    <div className="flex items-center gap-2">
                      <button onClick={() => approve(r.id)} className="text-xs bg-green-600 hover:bg-green-700 text-white px-2.5 py-1 rounded">Approve</button>
                      <button
                        onClick={() => { setDeclineTarget(r); setDeclineReason(""); setDeclineErr(""); }}
                        className="text-xs bg-white border border-red-300 text-red-700 hover:bg-red-50 px-2.5 py-1 rounded"
                      >
                        Decline
                      </button>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500 max-w-xs whitespace-normal">
                      {r.reviewedBy?.name || r.decidedBy || (r.status === "PENDING" ? "Pending review" : "")}
                      {r.reviewedAt && <span className="block text-[11px] text-slate-400">{new Date(r.reviewedAt).toLocaleString()}</span>}
                      {r.status === "DECLINED" && (r.declineReason || r.decisionRemark) && (
                        <span className="block text-red-700 mt-0.5">Reason: “{r.declineReason || r.decisionRemark}”</span>
                      )}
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

      {/* Mandatory Decline Reason Modal */}
      {declineTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true" aria-label="Decline Leave Request">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Decline Leave Request</h3>
              <button onClick={() => setDeclineTarget(null)} className="p-1 rounded border hover:bg-slate-100"><X size={15} /></button>
            </div>
            <div className="text-xs text-slate-600 bg-slate-50 border rounded-lg p-3 space-y-1">
              <div><b>Employee:</b> {declineTarget.employee.fullName} ({deptLabel(config, declineTarget.employee.department)})</div>
              <div><b>Request:</b> {leaveTypeLabel(declineTarget.type)} · {declineTarget.fromDate}{declineTarget.toDate !== declineTarget.fromDate ? ` → ${declineTarget.toDate}` : ""} ({declineTarget.days}d)</div>
              <div><b>Employee Reason:</b> {declineTarget.reason}</div>
            </div>
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-medium text-slate-700">Rejection Reason <span className="text-red-600">*</span> (min 10 chars)</span>
                <span className={declineReason.trim().length >= 10 ? "text-green-700" : "text-slate-400"}>{declineReason.trim().length} / 10</span>
              </div>
              <textarea
                rows={3}
                className="w-full border rounded-lg p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                placeholder="Explain why this leave request is being declined (at least 10 characters)…"
                value={declineReason}
                onChange={(e) => { setDeclineReason(e.target.value); setDeclineErr(""); }}
              />
            </div>
            {declineErr && (
              <div className="flex items-center gap-1.5 text-xs text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-lg">
                <AlertCircle size={14} /> {declineErr}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeclineTarget(null)} className="px-3.5 py-2 rounded-lg border text-sm">Cancel</button>
              <button
                onClick={submitDecline}
                disabled={deciding || declineReason.trim().length < 10}
                className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {deciding ? "Declining…" : "Confirm Decline"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
