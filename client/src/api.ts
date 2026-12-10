export type UserRole = "EMPLOYEE" | "DEPT_HEAD" | "HR_HEAD";

export interface AuthUser {
  id: string;
  empCode: string;
  name: string;
  email: string;
  role: UserRole;
  department: string;
}

const TOKEN_KEY = "hr_auth_token";
const USER_KEY = "hr_auth_user";

let unauthorizedHandler: (() => void) | null = null;
export function onUnauthorized(fn: () => void) {
  unauthorizedHandler = fn;
}

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function getUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function setSession(token: string, user: AuthUser) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch { /* ignore */ }
}

export function clearSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch { /* ignore */ }
}

export async function api<T = any>(path: string, opts?: { method?: string; body?: any }): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const r = await fetch("/api" + path, {
    method: opts?.method || (opts?.body ? "POST" : "GET"),
    headers,
    body: opts?.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await r.text();
  let j: any = {};
  try { j = text ? JSON.parse(text) : {}; } catch { j = {}; }
  if (r.status === 401 && path !== "/auth/login") {
    clearSession();
    unauthorizedHandler?.();
  }
  if (!r.ok) throw new Error(j.error || text || `Request failed (${r.status})`);
  return j;
}

export function csvDownloadUrl(path: string): string {
  const token = getToken();
  if (!token) return `/api${path}`;
  const sep = path.includes("?") ? "&" : "?";
  return `/api${path}${sep}token=${encodeURIComponent(token)}`;
}

export function subscribeSync(onSync: (topic: string) => void): () => void {
  const es = new EventSource("/api/events");
  const handler = (ev: MessageEvent) => {
    try {
      const data = JSON.parse(ev.data);
      if (data?.topic) onSync(data.topic);
    } catch { /* ignore */ }
  };
  es.addEventListener("sync", handler);
  return () => {
    es.removeEventListener("sync", handler);
    es.close();
  };
}

export interface AppConfig {
  departments: Array<{
    id: number;
    code: string;
    name: string;
    workSchedule: "MON_FRI" | "MON_SAT";
    shiftRuleId: number | null;
    headEmployeeId: number | null;
    shiftRule?: { id: number; name: string; lunchBreakMins: number; weeklyTargetHours: number; dailyShiftHours: number; shiftStart: string; shiftEnd: string } | null;
  }>;
  shiftRules: Array<{
    id: number;
    name: string;
    shiftStart: string;
    shiftEnd: string;
    dailyShiftHours: number;
    lunchBreakMins: number;
    weeklyTargetHours: number;
    isDefault: boolean;
  }>;
  leaveTypes: Array<{
    id: number;
    code: string;
    name: string;
    annualQuota: number;
    isPaid: boolean;
    isSystem: boolean;
  }>;
  customFields: Array<{
    id: number;
    entity: string;
    key: string;
    label: string;
    fieldType: "TEXT" | "SELECT" | "NUMBER" | "DATE";
    optionsJson: string;
  }>;
  attendanceStatuses: Array<{
    id: number;
    code: string;
    label: string;
    countsAsPaid: boolean;
    color: string;
    isSystem: boolean;
  }>;
  employees: Array<{
    id: number;
    empCode: string;
    fullName: string;
    department: string;
    designation: string;
  }>;
}

export function deptLabel(config: AppConfig | null, code: string): string {
  if (code === "ALL") return "All Departments";
  return config?.departments.find((d) => d.code === code)?.name || DEPTS[code] || code;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => fmt(new Date());
export const addDays = (s: string, n: number) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return fmt(d); };
export const mondayOf = (s: string) => { const d = new Date(s + "T00:00:00"); return addDays(s, -((d.getDay() + 6) % 7)); };
export const lastCompletedWeek = () => addDays(mondayOf(today()), -7);
export const DEPTS: Record<string, string> = { ALL: "All", TECH: "Tech Team", OPERATIONS: "Operations Team", SALES: "Sales Team", DESIGN: "Design Team" };
export const inr = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
