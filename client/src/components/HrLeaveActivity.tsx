import { useEffect, useState } from "react";
import { Download, ShieldAlert } from "lucide-react";
import { api, AppConfig, csvDownloadUrl, deptLabel, subscribeSync } from "../api";

interface Props {
  config: AppConfig | null;
}

export default function HrLeaveActivity({ config }: Props) {
  const [rows, setRows] = useState<any[]>([]);
  const [dept, setDept] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [err, setErr] = useState("");

  const load = () => {
    setErr("");
    api(`/hr/leave-activity?dept=${dept}&status=${status}`)
      .then(setRows)
      .catch((e) => setErr(e.message || "Failed to load activity log"));
  };

  useEffect(() => {
    load();
    return subscribeSync((topic) => {
      if (["leaves", "employees", "config"].includes(topic)) load();
    });
  }, [dept, status]);

  const leaveTypeLabel = (code: string) => {
    if (code === "COMP_EARN") return "Comp Off (Earned)";
    if (code === "COMP_OFF") return "Comp Off (Use)";
    return config?.leaveTypes.find((t) => t.code === code)?.name || code;
  };

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 text-white rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold uppercase tracking-wider">
            <ShieldAlert size={14} /> HR Head Exclusive Master Audit View
          </div>
          <h2 className="text-lg font-semibold mt-1">All-Department Leave & Approval Activity Log</h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Real-time audit trail of employee leave reasons, Department Head approval/decline actions, timestamps, and rejection reasons.
          </p>
        </div>
        <a
          href={csvDownloadUrl(`/hr/leave-activity/csv?dept=${dept}&status=${status}`)}
          className="inline-flex items-center gap-1.5 bg-white text-slate-900 px-3 py-2 rounded-lg text-xs font-medium hover:bg-slate-100"
        >
          <Download size={14} /> Download CSV
        </a>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="text-xs font-medium text-slate-600">
          Department
          <select className="ml-2 border rounded-md px-2.5 py-1.5 text-sm bg-white" value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="ALL">All Departments</option>
            {(config?.departments || []).map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">
          Status
          <select className="ml-2 border rounded-md px-2.5 py-1.5 text-sm bg-white" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="ALL">All Statuses</option>
            <option value="PENDING">PENDING</option>
            <option value="APPROVED">APPROVED</option>
            <option value="DECLINED">DECLINED</option>
          </select>
        </label>
      </div>

      {err && <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg text-sm">{err}</div>}

      <div className="bg-white rounded-xl border overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-left text-slate-600">
            <tr>
              <th className="p-3">Employee</th>
              <th className="p-3">Department</th>
              <th className="p-3">Leave Type & Dates</th>
              <th className="p-3">Employee Leave Reason</th>
              <th className="p-3">Status</th>
              <th className="p-3">Action By (Head / HR)</th>
              <th className="p-3">Action Timestamp</th>
              <th className="p-3">Decline Reason / Remark</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t align-top">
                <td className="p-3">
                  <div className="font-medium">{r.employee.fullName}</div>
                  <div className="text-xs text-slate-400 font-mono">{r.employee.empCode}</div>
                </td>
                <td className="p-3">{deptLabel(config, r.employee.department)}</td>
                <td className="p-3">
                  <div className="font-medium">{leaveTypeLabel(r.type)} ({r.days}d)</div>
                  <div className="text-xs text-slate-500">{r.fromDate}{r.toDate !== r.fromDate ? ` → ${r.toDate}` : ""}</div>
                </td>
                <td className="p-3 max-w-xs text-slate-700">{r.reason}</td>
                <td className="p-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${r.status === "APPROVED" ? "bg-green-100 text-green-700" : r.status === "DECLINED" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>
                    {r.status}
                  </span>
                </td>
                <td className="p-3 text-xs">
                  {r.reviewedBy ? (
                    <div>
                      <div className="font-medium text-slate-800">{r.reviewedBy.name}</div>
                      <div className="text-slate-500">{r.reviewedBy.role === "HR_HEAD" ? "HR Head" : `${deptLabel(config, r.reviewedBy.department)} Head`}</div>
                    </div>
                  ) : (
                    <span className="text-slate-400">{r.decidedBy || "Awaiting review"}</span>
                  )}
                </td>
                <td className="p-3 text-xs text-slate-500 whitespace-nowrap">
                  {r.reviewedAt ? new Date(r.reviewedAt).toLocaleString() : "—"}
                </td>
                <td className="p-3 max-w-xs text-xs">
                  {r.status === "DECLINED" ? (
                    <span className="text-red-700 font-medium">{r.declineReason || r.decisionRemark}</span>
                  ) : r.decisionRemark ? (
                    <span className="text-slate-600">{r.decisionRemark}</span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={8} className="p-6 text-center text-slate-500">No leave activity matches the current filter.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
