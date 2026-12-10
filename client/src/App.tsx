import { useEffect, useState } from "react";
import { LayoutDashboard, CalendarClock, Plane, Wallet, Settings, Upload, Users, ClipboardCheck, LogOut } from "lucide-react";
import { api, AppConfig, AuthUser, clearSession, deptLabel, getToken, getUser, onUnauthorized, subscribeSync } from "./api";
import Login from "./components/Login";
import Dashboard from "./components/Dashboard";
import Attendance from "./components/Attendance";
import Leaves from "./components/Leaves";
import HrLeaveActivity from "./components/HrLeaveActivity";
import Employees from "./components/Employees";
import Payroll from "./components/Payroll";
import AdminSettings from "./components/AdminSettings";
import CsvImportModal from "./components/CsvImportModal";

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(() => (getToken() ? getUser() : null));
  const [tab, setTab] = useState("dash");
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    onUnauthorized(() => {
      setUser(null);
      setConfig(null);
    });
  }, []);

  const loadConfig = () => {
    if (!getToken()) return;
    api<AppConfig>("/config").then(setConfig).catch(() => {});
  };

  useEffect(() => {
    if (!user) return;
    api<AuthUser>("/auth/me")
      .then((me) => {
        setUser(me);
        loadConfig();
      })
      .catch(() => {
        clearSession();
        setUser(null);
      });
    return subscribeSync((topic) => {
      if (topic === "config" || topic === "employees") loadConfig();
    });
  }, [user?.id]);

  const logout = () => {
    api("/auth/logout", { method: "POST" }).catch(() => {});
    clearSession();
    setUser(null);
    setConfig(null);
    setTab("dash");
  };

  if (!user) {
    return <Login onLogin={(u) => { setUser(u); setTab("dash"); }} />;
  }

  const isHrHead = user.role === "HR_HEAD";
  const tabs = [
    { id: "dash", label: "Dashboard", icon: LayoutDashboard, hrOnly: false },
    { id: "att", label: "Attendance", icon: CalendarClock, hrOnly: false },
    { id: "leave", label: "Leave & Comp-Off", icon: Plane, hrOnly: false },
    { id: "activity", label: "Activity Log", icon: ClipboardCheck, hrOnly: true },
    { id: "emp", label: "Employees", icon: Users, hrOnly: true },
    { id: "pay", label: "Payroll", icon: Wallet, hrOnly: true },
    { id: "admin", label: "Admin Settings", icon: Settings, hrOnly: true },
  ].filter((t) => isHrHead || !t.hrOnly);

  const roleBadge = isHrHead
    ? "HR Head (All Departments)"
    : user.role === "DEPT_HEAD"
      ? `${deptLabel(config, user.department)} Head`
      : `${deptLabel(config, user.department)} Employee`;

  return (
    <div className="min-h-screen">
      <header className="bg-slate-900 text-white no-print">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-lg font-semibold">HR Attendance, Leave & Payroll</h1>
            <span className={`text-xs px-2.5 py-0.5 rounded-full border ${isHrHead ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/30" : "bg-amber-500/20 text-amber-200 border-amber-400/30"}`}>
              {user.name} · {roleBadge}
            </span>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {isHrHead && (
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

            <button
              onClick={logout}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
              title="Sign Out"
            >
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-6" key={`${user.id}-${refreshKey}`}>
        {tab === "dash" && <Dashboard user={user} config={config} />}
        {tab === "att" && <Attendance user={user} config={config} />}
        {tab === "leave" && <Leaves user={user} config={config} />}
        {tab === "activity" && isHrHead && <HrLeaveActivity config={config} />}
        {tab === "emp" && isHrHead && (
          <Employees config={config} onChanged={loadConfig} onOpenImport={() => setImportOpen(true)} />
        )}
        {tab === "pay" && isHrHead && <Payroll config={config} />}
        {tab === "admin" && isHrHead && config && (
          <AdminSettings config={config} onUpdated={() => { loadConfig(); setRefreshKey((k) => k + 1); }} />
        )}
      </main>

      {isHrHead && (
        <CsvImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={() => { loadConfig(); setRefreshKey((k) => k + 1); }}
        />
      )}
    </div>
  );
}
