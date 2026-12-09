export type UserRole = "HR_ADMIN" | "DEPT_HEAD";

export interface ActorState {
  role: UserRole;
  deptCode: string | null;
}

let currentActor: ActorState = (() => {
  try {
    const saved = localStorage.getItem("hr_actor");
    if (saved) return JSON.parse(saved);
  } catch { /* ignore */ }
  return { role: "HR_ADMIN", deptCode: null };
})();

export function getActor(): ActorState {
  return currentActor;
}

export function setActor(role: UserRole, deptCode: string | null) {
  currentActor = { role, deptCode: role === "DEPT_HEAD" ? deptCode : null };
  try { localStorage.setItem("hr_actor", JSON.stringify(currentActor)); } catch { /* ignore */ }
}

export async function api<T = any>(path: string, opts?: { method?: string; body?: any }): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-user-role": currentActor.role,
  };
  if (currentActor.deptCode) headers["x-dept-code"] = currentActor.deptCode;

  const r = await fetch("/api" + path, {
    method: opts?.method || (opts?.body ? "POST" : "GET"),
    headers,
    body: opts?.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await r.text();
  let j: any = {};
  try { j = text ? JSON.parse(text) : {}; } catch { j = {}; }
  if (!r.ok) throw new Error(j.error || text || `Request failed (${r.status})`);
  return j;
}

export function csvDownloadUrl(path: string): string {
  const sep = path.includes("?") ? "&" : "?";
  const params = new URLSearchParams({ role: currentActor.role });
  if (currentActor.deptCode) params.set("deptCode", currentActor.deptCode);
  return `/api${path}${sep}${params.toString()}`;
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
