import { useEffect, useState } from "react";
import { Lock, Unlock, Download, X } from "lucide-react";
import { api, AppConfig, csvDownloadUrl, deptLabel, inr, MONTHS, subscribeSync } from "../api";

interface Props {
  config: AppConfig | null;
}

export default function Payroll({ config }: Props) {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [rows, setRows] = useState<any[]>([]);
  const [locked, setLocked] = useState(false);
  const [slip, setSlip] = useState<any>(null);
  const [msg, setMsg] = useState("");

  const load = async () => {
    try {
      setRows(await api(`/payroll?month=${month}&year=${year}`));
      setLocked((await api(`/payroll/status?month=${month}&year=${year}`)).locked);
    } catch (e: any) { setMsg("Error: " + e.message); }
  };
  useEffect(() => {
    load();
    return subscribeSync((topic) => {
      if (["payroll", "leaves", "attendance", "config"].includes(topic)) load();
    });
  }, [month, year]);

  const post = async (path: string, text: string) => { try { await api(path, { body: { month, year } }); setMsg(text); load(); } catch (e: any) { setMsg("Error: " + e.message); } };
  const total = rows.reduce((s, r) => s + r.netPayable, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 no-print">
        <select className="border rounded p-2 text-sm bg-white" value={month} onChange={(e) => setMonth(+e.target.value)}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
        <input type="number" className="border rounded p-2 text-sm w-24 bg-white" value={year} onChange={(e) => setYear(+e.target.value)} />
        {locked
          ? <button onClick={() => post("/payroll/unlock", "Attendance unlocked.")} className="flex items-center gap-1 border bg-white px-3 py-2 rounded text-sm"><Unlock size={14} />Unlock Attendance</button>
          : <button onClick={() => post("/payroll/lock", "Attendance locked for this month.")} className="flex items-center gap-1 bg-amber-600 text-white px-3 py-2 rounded text-sm"><Lock size={14} />Lock Attendance (Cutoff)</button>}
        <button onClick={() => post("/payroll/generate", "Payroll generated.")} className="bg-slate-900 text-white px-3 py-2 rounded text-sm">Generate Payroll</button>
        <a href={csvDownloadUrl(`/payroll/csv?month=${month}&year=${year}`)} className="flex items-center gap-1 border bg-white px-3 py-2 rounded text-sm"><Download size={14} />Download CSV</a>
        <button onClick={() => post("/payroll/mark-paid", "Marked as paid.")} className="border bg-white px-3 py-2 rounded text-sm">Mark Paid</button>
        <span className={`text-xs px-2 py-1 rounded-full ${locked ? "bg-amber-100 text-amber-800" : "bg-slate-200"}`}>{locked ? "🔒 Attendance locked" : "Attendance open"}</span>
      </div>
      {msg && <p className="text-sm text-slate-600 no-print">{msg}</p>}

      <div className="bg-white rounded-xl border overflow-x-auto no-print">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-left"><tr>
            {["Employee", "Gross", "Cal Days", "Paid", "LOP", "LOP Ded.", "EPF", "PT", "TDS", "Net Payable", "Status", ""].map((h) => <th key={h} className="p-3">{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="p-3">{r.employee.fullName}<div className="text-xs text-slate-500">{deptLabel(config, r.employee.department)}</div></td>
                <td className="p-3">{inr(r.employee.monthlyGrossSalary)}</td><td className="p-3">{r.calendarDays}</td>
                <td className="p-3">{r.paidDays}</td><td className={`p-3 ${r.lopDays ? "text-red-600 font-semibold" : ""}`}>{r.lopDays}</td>
                <td className="p-3">{inr(r.lopDeduction)}</td><td className="p-3">{inr(r.epfDeduction)}</td>
                <td className="p-3">{inr(r.ptDeduction)}</td><td className="p-3">{inr(r.tdsDeduction)}</td>
                <td className="p-3 font-semibold">{inr(r.netPayable)}</td><td className="p-3 text-xs">{r.payoutStatus}</td>
                <td className="p-3"><button onClick={() => setSlip(r)} className="text-xs border px-2 py-1 rounded">Payslip</button></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={12} className="p-6 text-center text-slate-500">No payroll yet – click “Generate Payroll”.</td></tr>}
          </tbody>
          {rows.length > 0 && <tfoot><tr className="border-t bg-slate-50 font-semibold"><td className="p-3" colSpan={9}>Total Net Payout</td><td className="p-3">{inr(total)}</td><td colSpan={2}></td></tr></tfoot>}
        </table>
      </div>
      <p className="text-xs text-slate-500 no-print">LOP = working days with no punch and no approved leave. Weekly 48-hr shortfalls are never included.</p>

      {slip && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="payslip bg-white rounded-xl shadow-xl w-full max-w-lg p-6">
            <div className="flex justify-between items-start no-print">
              <span />
              <div className="flex gap-2">
                <a href={csvDownloadUrl(`/payroll/csv?month=${slip.month}&year=${slip.year}`)} className="flex items-center gap-1 border px-2 py-1 rounded text-sm"><Download size={14} />Download CSV</a>
                <button onClick={() => setSlip(null)} className="border px-2 py-1 rounded"><X size={14} /></button>
              </div>
            </div>
            <h2 className="text-xl font-bold text-center">PAYSLIP</h2>
            <p className="text-center text-sm text-slate-500 mb-4">{MONTHS[slip.month - 1]} {slip.year}</p>
            <div className="grid grid-cols-2 gap-1 text-sm mb-4">
              <div>Name: <b>{slip.employee.fullName}</b></div><div>Emp Code: <b>{slip.employee.empCode}</b></div>
              <div>Department: {deptLabel(config, slip.employee.department)}</div><div>Designation: {slip.employee.designation}</div>
              <div>Calendar days: {slip.calendarDays}</div><div>Paid days: {slip.paidDays} (LOP {slip.lopDays})</div>
            </div>
            <table className="w-full text-sm border">
              <tbody>
                {[["Monthly Gross", slip.employee.monthlyGrossSalary], ["LOP Deduction", -slip.lopDeduction], ["Gross Earned", slip.grossEarned], ["EPF", -slip.epfDeduction], ["Professional Tax", -slip.ptDeduction], ["TDS", -slip.tdsDeduction]].map(([k, v]: any) => (
                  <tr key={k} className="border-b"><td className="p-2">{k}</td><td className="p-2 text-right">{inr(v)}</td></tr>
                ))}
                <tr className="bg-slate-100 font-bold"><td className="p-2">Net Payable</td><td className="p-2 text-right">{inr(slip.netPayable)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
