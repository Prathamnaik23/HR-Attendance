import { useEffect, useState } from "react";
import { UserPlus, Upload, Users, Trash2 } from "lucide-react";
import { api, AppConfig, deptLabel, inr, subscribeSync, today } from "../api";

interface Props {
  config: AppConfig | null;
  onChanged: () => void;
  onOpenImport: () => void;
}

function nextEmpCode(list: any[]): string {
  let max = 0;
  for (const e of list) {
    const m = /^EMP(\d+)$/i.exec(e.empCode || "");
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `EMP${String(max + 1).padStart(3, "0")}`;
}

export default function Employees({ config, onChanged, onOpenImport }: Props) {
  const [emps, setEmps] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [f, setF] = useState({
    empCode: "",
    fullName: "",
    department: config?.departments[0]?.code || "TECH",
    designation: "",
    monthlyGrossSalary: "45000",
    joiningDate: today(),
  });
  const [customFields, setCustomFields] = useState<Record<string, string>>({});

  const load = async () => {
    try {
      const list = await api<any[]>("/employees");
      setEmps(list);
      setF((prev) => ({
        ...prev,
        empCode: prev.empCode || nextEmpCode(list),
        department: prev.department || config?.departments[0]?.code || "TECH",
      }));
    } catch (e: any) {
      setErr(e.message || "Failed to load employees");
    }
  };

  useEffect(() => {
    load();
    return subscribeSync((topic) => {
      if (["employees", "config"].includes(topic)) load();
    });
  }, []);

  const addEmployee = async () => {
    setErr("");
    setMsg("");
    try {
      const created = await api("/admin/employees", {
        body: {
          ...f,
          monthlyGrossSalary: Number(f.monthlyGrossSalary),
          customFields,
        },
      });
      setMsg(`Added ${created.empCode} – ${created.fullName} (${deptLabel(config, created.department)}).`);
      const refreshed = await api<any[]>("/employees");
      setEmps(refreshed);
      setF({
        empCode: nextEmpCode(refreshed),
        fullName: "",
        department: f.department,
        designation: "",
        monthlyGrossSalary: "45000",
        joiningDate: today(),
      });
      setCustomFields({});
      onChanged();
    } catch (e: any) {
      setErr(e.message || "Failed to add employee");
    }
  };

  const toggleStatus = async (emp: any) => {
    setErr("");
    setMsg("");
    try {
      const next = emp.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
      await api(`/admin/employees/${emp.id}`, { method: "PUT", body: { status: next } });
      setMsg(`${emp.fullName} marked ${next}.`);
      load();
      onChanged();
    } catch (e: any) {
      setErr(e.message || "Failed to update employee");
    }
  };

  const deleteEmployee = async (emp: any) => {
    if (!window.confirm(`Permanently delete ${emp.empCode} – ${emp.fullName} and all their attendance, leave, and payroll records?`)) return;
    setErr("");
    setMsg("");
    try {
      await api(`/admin/employees/${emp.id}`, { method: "DELETE" });
      setMsg(`Deleted ${emp.empCode} – ${emp.fullName}.`);
      load();
      onChanged();
    } catch (e: any) {
      setErr(e.message || "Failed to delete employee");
    }
  };

  return (
    <div className="space-y-6">
      {msg && <div className="bg-green-50 border border-green-200 text-green-800 p-3 rounded-lg text-sm">{msg}</div>}
      {err && <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg text-sm">{err}</div>}

      <section className="bg-white rounded-xl border p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <UserPlus size={18} className="text-slate-700" />
            <h2 className="font-semibold">Add New Employee (HR Admin)</h2>
          </div>
          <button
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 border bg-white hover:bg-slate-50 px-3 py-1.5 rounded text-xs font-medium"
          >
            <Upload size={13} /> Bulk Import (.csv)
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 items-end">
          <label className="text-xs">Emp Code
            <input className="block w-full border rounded p-2 text-sm" placeholder="EMP013" value={f.empCode} onChange={(e) => setF({ ...f, empCode: e.target.value.toUpperCase() })} />
          </label>
          <label className="text-xs">Full Name
            <input className="block w-full border rounded p-2 text-sm" placeholder="e.g. Riya Patel" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
          </label>
          <label className="text-xs">Department
            <select className="block w-full border rounded p-2 text-sm" value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>
              {(config?.departments || []).map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
            </select>
          </label>
          <label className="text-xs">Designation
            <input className="block w-full border rounded p-2 text-sm" placeholder="e.g. UI Designer" value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} />
          </label>
          <label className="text-xs">Monthly Gross (₹)
            <input type="number" className="block w-full border rounded p-2 text-sm" value={f.monthlyGrossSalary} onChange={(e) => setF({ ...f, monthlyGrossSalary: e.target.value })} />
          </label>
          <label className="text-xs">Joining Date
            <input type="date" className="block w-full border rounded p-2 text-sm" value={f.joiningDate} onChange={(e) => setF({ ...f, joiningDate: e.target.value })} />
          </label>
        </div>

        {(config?.customFields || []).length > 0 && (
          <div className="flex flex-wrap gap-3 items-end pt-1">
            {config!.customFields.map((cf) => {
              let opts: string[] = [];
              try { opts = JSON.parse(cf.optionsJson || "[]"); } catch { opts = []; }
              return (
                <label key={cf.id} className="text-xs min-w-[160px]">
                  {cf.label}
                  {cf.fieldType === "SELECT" ? (
                    <select className="block w-full border rounded p-2 text-sm" value={customFields[cf.key] || ""} onChange={(e) => setCustomFields({ ...customFields, [cf.key]: e.target.value })}>
                      <option value="">Select…</option>
                      {opts.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input
                      type={cf.fieldType === "NUMBER" ? "number" : cf.fieldType === "DATE" ? "date" : "text"}
                      className="block w-full border rounded p-2 text-sm"
                      value={customFields[cf.key] || ""}
                      onChange={(e) => setCustomFields({ ...customFields, [cf.key]: e.target.value })}
                    />
                  )}
                </label>
              );
            })}
          </div>
        )}

        <div>
          <button onClick={addEmployee} className="inline-flex items-center gap-1.5 bg-slate-900 text-white px-4 py-2 rounded text-sm">
            <UserPlus size={15} /> Add Employee
          </button>
        </div>
      </section>

      <section className="bg-white rounded-xl border overflow-x-auto">
        <div className="flex items-center gap-2 p-4 pb-2">
          <Users size={18} className="text-slate-700" />
          <h2 className="font-semibold">Employee Directory ({emps.length})</h2>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-left text-slate-600">
            <tr>
              <th className="p-3">Emp Code</th>
              <th className="p-3">Name</th>
              <th className="p-3">Department</th>
              <th className="p-3">Designation</th>
              <th className="p-3">Gross Salary</th>
              <th className="p-3">Joining Date</th>
              {(config?.customFields || []).map((cf) => <th key={cf.id} className="p-3">{cf.label}</th>)}
              <th className="p-3">Status</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {emps.map((e) => {
              let custom: Record<string, string> = {};
              try { custom = e.customFieldsJson ? JSON.parse(e.customFieldsJson) : {}; } catch { custom = {}; }
              return (
                <tr key={e.id} className="border-t">
                  <td className="p-3 font-mono text-xs">{e.empCode}</td>
                  <td className="p-3 font-medium">{e.fullName}</td>
                  <td className="p-3">{deptLabel(config, e.department)}</td>
                  <td className="p-3">{e.designation}</td>
                  <td className="p-3">{inr(e.monthlyGrossSalary)}</td>
                  <td className="p-3">{e.joiningDate}</td>
                  {(config?.customFields || []).map((cf) => <td key={cf.id} className="p-3 text-slate-600">{custom[cf.key] || "–"}</td>)}
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs ${e.status === "ACTIVE" ? "bg-green-100 text-green-700" : "bg-slate-200 text-slate-600"}`}>
                      {e.status}
                    </span>
                  </td>
                  <td className="p-3 whitespace-nowrap space-x-1.5">
                    <button onClick={() => toggleStatus(e)} className="text-xs border px-2 py-1 rounded hover:bg-slate-50">
                      {e.status === "ACTIVE" ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      onClick={() => deleteEmployee(e)}
                      className="inline-flex items-center gap-1 text-xs border border-red-200 text-red-700 px-2 py-1 rounded hover:bg-red-50"
                      title={`Delete ${e.fullName}`}
                    >
                      <Trash2 size={12} /> Delete
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}

