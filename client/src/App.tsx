import { useEffect, useState } from "react";
import { LayoutDashboard, CalendarClock, Plane, Wallet, Settings, Upload, Shield, Users } from "lucide-react";
import { api, AppConfig, ActorState, getActor, setActor, subscribeSync, UserRole, deptLabel } from "./api";
import Dashboard from "./components/Dashboard";
import Attendance from "./components/Attendance";
import Leaves from "./components/Leaves";
import Employees from "./components/Employees";
import Payroll from "./components/Payroll";
import AdminSettings from "./components/AdminSettings";
import CsvImportModal from "./components/CsvImportModal";

export default function App() {
  const [tab, setTab] = useState("dash");
  const [actor, setActorState] = useState<ActorState>(getActor);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const loadConfig = () => {
    api<AppConfig>("/config").then(setConfig).catch(() => {});
  };

  useEffect(() => {
    loadConfig();
    return subscribeSync((topic) => {
      if (topic === "config" || topic === "employees") loadConfig();
    });
  }, []);

  const switchRole = (val: string) => {
    if (val === "HR_ADMIN") {
      setActor("HR_ADMIN", null);
      setActorState({ role: "HR_ADMIN", deptCode: null });
    } else {
      const deptCode = val.replace("DEPT_HEAD:", "");
      setActor("DEPT_HEAD", deptCode);
      setActorState({ role: "DEPT_HEAD", deptCode });
      if (tab === "pay" || tab === "admin" || tab === "emp") setTab("dash");
    }
    setRefreshKey((k) => k + 1);
  };

  const tabs = [
    { id: "dash", label: "Dashboard", icon: LayoutDashboard, adminOnly: false },
    { id: "att", label: "Attendance", icon: CalendarClock, adminOnly: false },
    { id: "leave", label: "Leave & Comp-Off", icon: Plane, adminOnly: false },
    { id: "emp", label: "Employees", icon: Users, adminOnly: true },
    { id: "pay", label: "Payroll", icon: Wallet, adminOnly: true },
    { id: "admin", label: "Admin Settings", icon: Settings, adminOnly: true },
  ].filter((t) => actor.role === "HR_ADMIN" || !t.adminOnly);

  const roleValue = actor.role === "HR_ADMIN" ? "HR_ADMIN" : `DEPT_HEAD:${actor.deptCode}`;
  const activeDeptName = actor.deptCode ? deptLabel(config, actor.deptCode) : "";

  return (
    <div className="min-h-screen">
      <header className="bg-slate-900 text-white no-print">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-lg font-semibold">HR Attendance, Leave & Payroll</h1>
            {actor.role === "DEPT_HEAD" && (
              <span className="text-xs bg-amber-500/20 text-amber-200 border border-amber-400/30 px-2.5 py-0.5 rounded-full">
                Scoped: {activeDeptName} Head
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <label className="flex items-center gap-1.5 text-xs bg-slate-800 border border-slate-700 rounded-md px-2.5 py-1.5">
              <Shield size={14} className="text-slate-300" />
              <span className="text-slate-400">Role:</span>
              <select
                aria-label="Active Role"
                className="bg-transparent text-white text-xs focus:outline-none cursor-pointer"
                value={roleValue}
                onChange={(e) => switchRole(e.target.value)}
              >
                <option value="HR_ADMIN" className="text-slate-900">HR Admin (Full Access)</option>
                {(config?.departments || []).map((d) => {
                  const head = config?.employees.find((e) => e.id === d.headEmployeeId);
                  return (
                    <option key={d.code} value={`DEPT_HEAD:${d.code}`} className="text-slate-900">
                      {d.name} Head{head ? ` — ${head.fullName}` : ""}
                    </option>
                  );
                })}
              </select>
            </label>

            {actor.role === "HR_ADMIN" && (
              <button
                onClick={() => setImportOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                <Upload size={14} /> Import CSV
              </button>
            )}

            <nav className="flex gap-1 flex-wrap">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm ${tab === t.id ? "bg-white text-slate-900" : "text-slate-300 hover:bg-slate-800"}`}
                >
                  <t.icon size={16} /> {t.label}
                </button>
              ))}
            </nav>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-6" key={`${roleValue}-${refreshKey}`}>
        {tab === "dash" && <Dashboard actor={actor} config={config} />}
        {tab === "att" && <Attendance actor={actor} config={config} />}
        {tab === "leave" && <Leaves actor={actor} config={config} />}
        {tab === "emp" && actor.role === "HR_ADMIN" && (
          <Employees config={config} onChanged={loadConfig} onOpenImport={() => setImportOpen(true)} />
        )}
        {tab === "pay" && actor.role === "HR_ADMIN" && <Payroll config={config} />}
        {tab === "admin" && actor.role === "HR_ADMIN" && config && (
          <AdminSettings config={config} onUpdated={() => { loadConfig(); setRefreshKey((k) => k + 1); }} />
        )}
      </main>

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => { loadConfig(); setRefreshKey((k) => k + 1); }}
      />
    </div>
  );
}
