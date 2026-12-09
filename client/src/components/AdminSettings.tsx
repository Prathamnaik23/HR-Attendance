import { useEffect, useState } from "react";
import { Building2, Clock, Plane, Sliders, Trash2, Save, Plus, UserCheck } from "lucide-react";
import { api, AppConfig } from "../api";

interface Props {
  config: AppConfig;
  onUpdated: () => void;
}

export default function AdminSettings({ config, onUpdated }: Props) {
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // New Department form
  const [newDept, setNewDept] = useState({ name: "", code: "", workSchedule: "MON_FRI", shiftRuleId: String(config.shiftRules[0]?.id || ""), headEmployeeId: "" });

  // New Shift Rule form
  const [newShift, setNewShift] = useState({ name: "", shiftStart: "09:30", shiftEnd: "19:30", dailyShiftHours: "10", lunchBreakMins: "30", weeklyTargetHours: "48", isDefault: false });

  // New Leave Type form
  const [newLeave, setNewLeave] = useState({ code: "", name: "", annualQuota: "5", isPaid: true });

  // New Custom Field & Attendance Status
  const [newField, setNewField] = useState({ label: "", fieldType: "TEXT", options: "" });
  const [newStatus, setNewStatus] = useState({ code: "", label: "", countsAsPaid: true });

  // Inline Employee Custom Field Editor
  const [selectedEmpId, setSelectedEmpId] = useState(String(config.employees[0]?.id || ""));
  const [empDetail, setEmpDetail] = useState<any>(null);
  const [customVals, setCustomVals] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!selectedEmpId) return;
    api("/employees").then((list: any[]) => {
      const found = list.find((e) => String(e.id) === selectedEmpId);
      setEmpDetail(found || null);
      try { setCustomVals(found?.customFieldsJson ? JSON.parse(found.customFieldsJson) : {}); }
      catch { setCustomVals({}); }
    }).catch(() => {});
  }, [selectedEmpId, config.employees]);

  const run = async (fn: () => Promise<any>, okMsg: string) => {
    setErr("");
    setMsg("");
    try {
      await fn();
      setMsg(okMsg);
      onUpdated();
    } catch (e: any) {
      setErr(e.message || "Action failed");
    }
  };

  return (
    <div className="space-y-6">
      {msg && <div className="bg-green-50 border border-green-200 text-green-800 p-3 rounded-lg text-sm">{msg}</div>}
      {err && <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg text-sm">{err}</div>}

      {/* 1. Departments & Department Heads */}
      <section className="bg-white rounded-xl border p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Building2 size={18} className="text-slate-700" />
          <h2 className="font-semibold">Departments, Working Days & Department Heads</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-left text-slate-600">
              <tr>
                <th className="p-2.5">Code</th>
                <th className="p-2.5">Department Name</th>
                <th className="p-2.5">Work Schedule</th>
                <th className="p-2.5">Shift Rule</th>
                <th className="p-2.5">Department Head (RBAC)</th>
                <th className="p-2.5">Actions</th>
              </tr>
            </thead>
            <tbody>
              {config.departments.map((d) => (
                <DepartmentRow
                  key={d.id}
                  dept={d}
                  shiftRules={config.shiftRules}
                  employees={config.employees}
                  onSave={(data) => run(() => api(`/admin/departments/${d.id}`, { method: "PUT", body: data }), `Updated ${d.name}.`)}
                  onDelete={() => run(() => api(`/admin/departments/${d.id}`, { method: "DELETE" }), `Deactivated ${d.name}.`)}
                />
              ))}
            </tbody>
          </table>
        </div>

        <div className="border-t pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Add New Department</h3>
          <div className="flex flex-wrap gap-2 items-end">
            <label className="text-xs">Name<input className="block border rounded p-2 text-sm" placeholder="e.g. Marketing Team" value={newDept.name} onChange={(e) => setNewDept({ ...newDept, name: e.target.value })} /></label>
            <label className="text-xs">Code (optional)<input className="block border rounded p-2 text-sm w-32" placeholder="MARKETING" value={newDept.code} onChange={(e) => setNewDept({ ...newDept, code: e.target.value })} /></label>
            <label className="text-xs">Working Days
              <select className="block border rounded p-2 text-sm" value={newDept.workSchedule} onChange={(e) => setNewDept({ ...newDept, workSchedule: e.target.value })}>
                <option value="MON_FRI">Mon – Fri (Sat & Sun Off)</option>
                <option value="MON_SAT">Mon – Sat (Sun Off)</option>
              </select>
            </label>
            <label className="text-xs">Shift Rule
              <select className="block border rounded p-2 text-sm" value={newDept.shiftRuleId} onChange={(e) => setNewDept({ ...newDept, shiftRuleId: e.target.value })}>
                <option value="">Default Shift</option>
                {config.shiftRules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="text-xs">Department Head
              <select className="block border rounded p-2 text-sm" value={newDept.headEmployeeId} onChange={(e) => setNewDept({ ...newDept, headEmployeeId: e.target.value })}>
                <option value="">Unassigned</option>
                {config.employees.map((e) => <option key={e.id} value={e.id}>{e.empCode} – {e.fullName}</option>)}
              </select>
            </label>
            <button
              onClick={() => run(async () => {
                await api("/admin/departments", { body: newDept });
                setNewDept({ name: "", code: "", workSchedule: "MON_FRI", shiftRuleId: String(config.shiftRules[0]?.id || ""), headEmployeeId: "" });
              }, "Department added.")}
              className="inline-flex items-center gap-1 bg-slate-900 text-white px-3 py-2 rounded text-sm"
            >
              <Plus size={14} /> Add Department
            </button>
          </div>
        </div>
      </section>

      {/* 2. Shift & Break Rules */}
      <section className="bg-white rounded-xl border p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Clock size={18} className="text-slate-700" />
          <h2 className="font-semibold">Shift, Lunch Break & Weekly Target Rules</h2>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {config.shiftRules.map((r) => (
            <div key={r.id} className="border rounded-lg p-3 flex items-center justify-between gap-3 text-sm">
              <div>
                <div className="font-medium">
                  {r.name} {r.isDefault && <span className="ml-1 text-[11px] bg-slate-900 text-white px-2 py-0.5 rounded-full">Default</span>}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {r.shiftStart}–{r.shiftEnd} ({r.dailyShiftHours}h shift) · {r.lunchBreakMins}m lunch · {r.weeklyTargetHours}h/wk warning target
                </div>
              </div>
              {!r.isDefault && (
                <button
                  onClick={() => run(() => api(`/admin/shift-rules/${r.id}`, { method: "DELETE" }), "Shift rule deleted.")}
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                  title="Delete shift rule"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="border-t pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Add Shift / Break Rule</h3>
          <div className="flex flex-wrap gap-2 items-end">
            <label className="text-xs">Rule Name<input className="block border rounded p-2 text-sm" placeholder="e.g. Shift B (9h)" value={newShift.name} onChange={(e) => setNewShift({ ...newShift, name: e.target.value })} /></label>
            <label className="text-xs">Start<input type="time" className="block border rounded p-2 text-sm" value={newShift.shiftStart} onChange={(e) => setNewShift({ ...newShift, shiftStart: e.target.value })} /></label>
            <label className="text-xs">End<input type="time" className="block border rounded p-2 text-sm" value={newShift.shiftEnd} onChange={(e) => setNewShift({ ...newShift, shiftEnd: e.target.value })} /></label>
            <label className="text-xs">Daily Hrs<input type="number" className="block border rounded p-2 text-sm w-20" value={newShift.dailyShiftHours} onChange={(e) => setNewShift({ ...newShift, dailyShiftHours: e.target.value })} /></label>
            <label className="text-xs">Lunch (min)<input type="number" className="block border rounded p-2 text-sm w-24" value={newShift.lunchBreakMins} onChange={(e) => setNewShift({ ...newShift, lunchBreakMins: e.target.value })} /></label>
            <label className="text-xs">Weekly Target (h)<input type="number" className="block border rounded p-2 text-sm w-28" value={newShift.weeklyTargetHours} onChange={(e) => setNewShift({ ...newShift, weeklyTargetHours: e.target.value })} /></label>
            <label className="flex items-center gap-1.5 text-xs pb-2"><input type="checkbox" checked={newShift.isDefault} onChange={(e) => setNewShift({ ...newShift, isDefault: e.target.checked })} /> Set Default</label>
            <button
              onClick={() => run(async () => {
                await api("/admin/shift-rules", { body: newShift });
                setNewShift({ name: "", shiftStart: "09:30", shiftEnd: "19:30", dailyShiftHours: "10", lunchBreakMins: "30", weeklyTargetHours: "48", isDefault: false });
              }, "Shift rule created.")}
              className="inline-flex items-center gap-1 bg-slate-900 text-white px-3 py-2 rounded text-sm"
            >
              <Plus size={14} /> Add Rule
            </button>
          </div>
        </div>
      </section>

      {/* 3. Leave Types & Quotas */}
      <section className="bg-white rounded-xl border p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Plane size={18} className="text-slate-700" />
          <h2 className="font-semibold">Leave Types & Annual Quotas</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-left text-slate-600">
              <tr><th className="p-2.5">Code</th><th className="p-2.5">Name</th><th className="p-2.5">Annual Quota</th><th className="p-2.5">Paid Leave</th><th className="p-2.5">Actions</th></tr>
            </thead>
            <tbody>
              {config.leaveTypes.map((lt) => (
                <LeaveTypeRow
                  key={lt.id}
                  lt={lt}
                  onSave={(data) => run(() => api(`/admin/leave-types/${lt.id}`, { method: "PUT", body: data }), `Updated ${lt.name}.`)}
                  onDelete={() => run(() => api(`/admin/leave-types/${lt.id}`, { method: "DELETE" }), `Removed ${lt.name}.`)}
                />
              ))}
            </tbody>
          </table>
        </div>

        <div className="border-t pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Add Custom Leave Type</h3>
          <div className="flex flex-wrap gap-2 items-end">
            <label className="text-xs">Name<input className="block border rounded p-2 text-sm" placeholder="e.g. Paternity Leave" value={newLeave.name} onChange={(e) => setNewLeave({ ...newLeave, name: e.target.value })} /></label>
            <label className="text-xs">Code<input className="block border rounded p-2 text-sm w-28" placeholder="PAT" value={newLeave.code} onChange={(e) => setNewLeave({ ...newLeave, code: e.target.value })} /></label>
            <label className="text-xs">Annual Quota<input type="number" className="block border rounded p-2 text-sm w-28" value={newLeave.annualQuota} onChange={(e) => setNewLeave({ ...newLeave, annualQuota: e.target.value })} /></label>
            <label className="flex items-center gap-1.5 text-xs pb-2"><input type="checkbox" checked={newLeave.isPaid} onChange={(e) => setNewLeave({ ...newLeave, isPaid: e.target.checked })} /> Paid</label>
            <button
              onClick={() => run(async () => {
                await api("/admin/leave-types", { body: newLeave });
                setNewLeave({ code: "", name: "", annualQuota: "5", isPaid: true });
              }, "Leave type added.")}
              className="inline-flex items-center gap-1 bg-slate-900 text-white px-3 py-2 rounded text-sm"
            >
              <Plus size={14} /> Add Leave Type
            </button>
          </div>
        </div>
      </section>

      {/* 4. Custom Employee Fields & Attendance Statuses */}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="bg-white rounded-xl border p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders size={18} className="text-slate-700" />
            <h2 className="font-semibold">Custom Employee Profile Fields</h2>
          </div>

          <div className="space-y-2">
            {config.customFields.map((cf) => {
              let opts: string[] = [];
              try { opts = JSON.parse(cf.optionsJson || "[]"); } catch { opts = []; }
              return (
                <div key={cf.id} className="border rounded-lg p-2.5 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-medium">{cf.label}</span> <code className="text-xs text-slate-500">({cf.key})</code>
                    <div className="text-xs text-slate-500">Type: {cf.fieldType}{opts.length > 0 ? ` · Options: ${opts.join(", ")}` : ""}</div>
                  </div>
                  <button onClick={() => run(() => api(`/admin/custom-fields/${cf.id}`, { method: "DELETE" }), "Custom field removed.")} className="p-1 text-red-600 hover:bg-red-50 rounded"><Trash2 size={14} /></button>
                </div>
              );
            })}
          </div>

          <div className="border-t pt-3 space-y-2">
            <div className="flex flex-wrap gap-2 items-end">
              <label className="text-xs flex-1 min-w-[140px]">Field Label<input className="block w-full border rounded p-2 text-sm" placeholder="e.g. Shift Location" value={newField.label} onChange={(e) => setNewField({ ...newField, label: e.target.value })} /></label>
              <label className="text-xs">Type
                <select className="block border rounded p-2 text-sm" value={newField.fieldType} onChange={(e) => setNewField({ ...newField, fieldType: e.target.value })}>
                  <option value="TEXT">Text</option>
                  <option value="SELECT">Dropdown</option>
                  <option value="NUMBER">Number</option>
                  <option value="DATE">Date</option>
                </select>
              </label>
            </div>
            {newField.fieldType === "SELECT" && (
              <label className="text-xs block">Dropdown Options (comma-separated)
                <input className="block w-full border rounded p-2 text-sm" placeholder="Ahmedabad HQ, Mumbai, Remote" value={newField.options} onChange={(e) => setNewField({ ...newField, options: e.target.value })} />
              </label>
            )}
            <button
              onClick={() => run(async () => {
                await api("/admin/custom-fields", { body: newField });
                setNewField({ label: "", fieldType: "TEXT", options: "" });
              }, "Custom field added.")}
              className="inline-flex items-center gap-1 bg-slate-900 text-white px-3 py-1.5 rounded text-sm"
            >
              <Plus size={14} /> Add Field
            </button>
          </div>
        </section>

        <section className="bg-white rounded-xl border p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserCheck size={18} className="text-slate-700" />
            <h2 className="font-semibold">Custom Attendance Statuses</h2>
          </div>

          <div className="flex flex-wrap gap-2">
            {config.attendanceStatuses.map((st) => (
              <div key={st.id} className="border rounded-lg px-2.5 py-1.5 text-xs flex items-center gap-2 bg-slate-50">
                <span className="font-medium">{st.label}</span>
                <code className="text-slate-500">{st.code}</code>
                <span className={`px-1.5 py-0.5 rounded ${st.countsAsPaid ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                  {st.countsAsPaid ? "Paid" : "Unpaid"}
                </span>
                {!st.isSystem && (
                  <button onClick={() => run(() => api(`/admin/attendance-statuses/${st.id}`, { method: "DELETE" }), "Status removed.")} className="text-red-600 hover:text-red-800"><Trash2 size={12} /></button>
                )}
              </div>
            ))}
          </div>

          <div className="border-t pt-3 flex flex-wrap gap-2 items-end">
            <label className="text-xs">Label<input className="block border rounded p-2 text-sm w-36" placeholder="e.g. On Duty" value={newStatus.label} onChange={(e) => setNewStatus({ ...newStatus, label: e.target.value })} /></label>
            <label className="text-xs">Code<input className="block border rounded p-2 text-sm w-24" placeholder="ONDUTY" value={newStatus.code} onChange={(e) => setNewStatus({ ...newStatus, code: e.target.value })} /></label>
            <label className="flex items-center gap-1.5 text-xs pb-2"><input type="checkbox" checked={newStatus.countsAsPaid} onChange={(e) => setNewStatus({ ...newStatus, countsAsPaid: e.target.checked })} /> Counts as Paid</label>
            <button
              onClick={() => run(async () => {
                await api("/admin/attendance-statuses", { body: newStatus });
                setNewStatus({ code: "", label: "", countsAsPaid: true });
              }, "Attendance status added.")}
              className="inline-flex items-center gap-1 bg-slate-900 text-white px-3 py-2 rounded text-sm"
            >
              <Plus size={14} /> Add Status
            </button>
          </div>
        </section>
      </div>

      {/* 5. Edit Employee Custom Fields */}
      {config.customFields.length > 0 && (
        <section className="bg-white rounded-xl border p-5 space-y-3">
          <h2 className="font-semibold">Employee Profile Custom Attributes</h2>
          <div className="flex flex-wrap gap-3 items-end">
            <label className="text-xs">Employee
              <select className="block border rounded p-2 text-sm" value={selectedEmpId} onChange={(e) => setSelectedEmpId(e.target.value)}>
                {config.employees.map((e) => <option key={e.id} value={e.id}>{e.empCode} – {e.fullName} ({e.department})</option>)}
              </select>
            </label>
            {config.customFields.map((cf) => {
              let opts: string[] = [];
              try { opts = JSON.parse(cf.optionsJson || "[]"); } catch { opts = []; }
              return (
                <label key={cf.id} className="text-xs">
                  {cf.label}
                  {cf.fieldType === "SELECT" ? (
                    <select className="block border rounded p-2 text-sm" value={customVals[cf.key] || ""} onChange={(e) => setCustomVals({ ...customVals, [cf.key]: e.target.value })}>
                      <option value="">Select…</option>
                      {opts.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input
                      type={cf.fieldType === "NUMBER" ? "number" : cf.fieldType === "DATE" ? "date" : "text"}
                      className="block border rounded p-2 text-sm"
                      value={customVals[cf.key] || ""}
                      onChange={(e) => setCustomVals({ ...customVals, [cf.key]: e.target.value })}
                    />
                  )}
                </label>
              );
            })}
            {empDetail && (
              <button
                onClick={() => run(() => api(`/admin/employees/${empDetail.id}`, { method: "PUT", body: { customFields: customVals } }), `Saved attributes for ${empDetail.fullName}.`)}
                className="inline-flex items-center gap-1 bg-slate-900 text-white px-3 py-2 rounded text-sm"
              >
                <Save size={14} /> Save Profile Fields
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function DepartmentRow({ dept, shiftRules, employees, onSave, onDelete }: {
  dept: AppConfig["departments"][number];
  shiftRules: AppConfig["shiftRules"];
  employees: AppConfig["employees"];
  onSave: (data: any) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(dept.name);
  const [workSchedule, setWorkSchedule] = useState(dept.workSchedule);
  const [shiftRuleId, setShiftRuleId] = useState(String(dept.shiftRuleId || ""));
  const [headEmployeeId, setHeadEmployeeId] = useState(String(dept.headEmployeeId || ""));

  useEffect(() => {
    setName(dept.name);
    setWorkSchedule(dept.workSchedule);
    setShiftRuleId(String(dept.shiftRuleId || ""));
    setHeadEmployeeId(String(dept.headEmployeeId || ""));
  }, [dept]);

  return (
    <tr className="border-t">
      <td className="p-2.5 font-mono text-xs">{dept.code}</td>
      <td className="p-2.5"><input className="border rounded px-2 py-1 text-sm w-40" value={name} onChange={(e) => setName(e.target.value)} /></td>
      <td className="p-2.5">
        <select className="border rounded px-2 py-1 text-sm" value={workSchedule} onChange={(e) => setWorkSchedule(e.target.value as any)}>
          <option value="MON_FRI">Mon – Fri</option>
          <option value="MON_SAT">Mon – Sat</option>
        </select>
      </td>
      <td className="p-2.5">
        <select className="border rounded px-2 py-1 text-sm max-w-[190px]" value={shiftRuleId} onChange={(e) => setShiftRuleId(e.target.value)}>
          <option value="">Default Shift</option>
          {shiftRules.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </td>
      <td className="p-2.5">
        <select className="border rounded px-2 py-1 text-sm max-w-[200px]" value={headEmployeeId} onChange={(e) => setHeadEmployeeId(e.target.value)}>
          <option value="">Unassigned</option>
          {employees.map((e) => <option key={e.id} value={e.id}>{e.empCode} – {e.fullName}</option>)}
        </select>
      </td>
      <td className="p-2.5 whitespace-nowrap space-x-1">
        <button onClick={() => onSave({ name, workSchedule, shiftRuleId: shiftRuleId || null, headEmployeeId: headEmployeeId || null })} className="text-xs bg-slate-900 text-white px-2.5 py-1 rounded">Save</button>
        {!["TECH", "OPERATIONS", "SALES", "DESIGN"].includes(dept.code) && (
          <button onClick={onDelete} className="text-xs border text-red-600 px-2 py-1 rounded">Remove</button>
        )}
      </td>
    </tr>
  );
}

function LeaveTypeRow({ lt, onSave, onDelete }: {
  lt: AppConfig["leaveTypes"][number];
  onSave: (data: any) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(lt.name);
  const [quota, setQuota] = useState(String(lt.annualQuota));
  const [isPaid, setIsPaid] = useState(lt.isPaid);

  return (
    <tr className="border-t">
      <td className="p-2.5 font-mono text-xs">{lt.code}</td>
      <td className="p-2.5"><input className="border rounded px-2 py-1 text-sm w-44" value={name} onChange={(e) => setName(e.target.value)} /></td>
      <td className="p-2.5"><input type="number" className="border rounded px-2 py-1 text-sm w-20" value={quota} onChange={(e) => setQuota(e.target.value)} /></td>
      <td className="p-2.5"><input type="checkbox" checked={isPaid} onChange={(e) => setIsPaid(e.target.checked)} /></td>
      <td className="p-2.5 space-x-1">
        <button onClick={() => onSave({ name, annualQuota: +quota, isPaid })} className="text-xs bg-slate-900 text-white px-2.5 py-1 rounded">Save</button>
        {!lt.isSystem && <button onClick={onDelete} className="text-xs border text-red-600 px-2 py-1 rounded">Remove</button>}
      </td>
    </tr>
  );
}

