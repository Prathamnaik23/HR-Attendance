import { useState } from "react";
import { Lock, LogIn, ShieldCheck, AlertCircle } from "lucide-react";
import { api, AuthUser, setSession } from "../api";

interface Props {
  onLogin: (user: AuthUser) => void;
}

const DEMO_ACCOUNTS = [
  { label: "HR Head (All Depts)", email: "hr.head@company.com", pass: "hrhead123", role: "HR_HEAD", dept: "ALL" },
  { label: "Tech Head", email: "tech.head@company.com", pass: "techhead123", role: "DEPT_HEAD", dept: "TECH" },
  { label: "Design Head", email: "design.head@company.com", pass: "designhead123", role: "DEPT_HEAD", dept: "DESIGN" },
  { label: "Operations Head", email: "ops.head@company.com", pass: "opshead123", role: "DEPT_HEAD", dept: "OPERATIONS" },
  { label: "Sales Head", email: "sales.head@company.com", pass: "saleshead123", role: "DEPT_HEAD", dept: "SALES" },
  { label: "Employee (Diya - Tech)", email: "diya.patel@company.com", pass: "employee123", role: "EMPLOYEE", dept: "TECH" },
];

export default function Login({ onLogin }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const res = await api<{ token: string; user: AuthUser }>("/auth/login", {
        body: { email, password },
      });
      setSession(res.token, res.user);
      onLogin(res.user);
    } catch (e: any) {
      setErr(e.message || "Login failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid md:grid-cols-2 gap-6 items-stretch">
        <form onSubmit={submit} className="bg-white rounded-2xl border shadow-sm p-8 flex flex-col justify-center space-y-5">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-slate-900 text-white">
              <Lock size={20} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">HR Attendance & Payroll</h1>
              <p className="text-xs text-slate-500">Role-Based Authenticated Portal</p>
            </div>
          </div>

          {err && (
            <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg text-xs">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{err}</span>
            </div>
          )}

          <div className="space-y-3">
            <label className="block text-xs font-medium text-slate-600">
              Email or Employee Code
              <input
                type="text"
                required
                className="mt-1 block w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                placeholder="e.g. tech.head@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Password
              <input
                type="password"
                required
                className="mt-1 block w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white py-2.5 rounded-lg text-sm font-medium disabled:opacity-50"
          >
            <LogIn size={16} /> {busy ? "Signing in…" : "Sign In"}
          </button>
        </form>

        <div className="bg-slate-900 text-white rounded-2xl p-7 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider mb-2">
              <ShieldCheck size={15} /> Isolated Role Logins
            </div>
            <h2 className="text-lg font-semibold">Department Head & HR Accounts</h2>
            <p className="text-xs text-slate-400 mt-1">
              Each Department Head login is strictly isolated to their own team. Click any account below to prefill credentials, then click Sign In.
            </p>
          </div>

          <div className="space-y-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => { setEmail(acc.email); setPassword(acc.pass); setErr(""); }}
                className="w-full text-left bg-slate-800 hover:bg-slate-700/80 border border-slate-700 rounded-xl px-3.5 py-2.5 transition-colors"
              >
                <div className="flex items-center justify-between text-sm font-medium">
                  <span>{acc.label}</span>
                  <span className="text-[11px] bg-slate-700 text-slate-200 px-2 py-0.5 rounded-full">{acc.role}</span>
                </div>
                <div className="text-xs text-slate-400 mt-0.5 font-mono">
                  {acc.email} · {acc.pass}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
