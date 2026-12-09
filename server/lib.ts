// ---- Date & business-rule helpers (all dates are "YYYY-MM-DD" strings) ----
export const pad = (n: number) => String(n).padStart(2, "0");
export const r2 = (n: number) => Math.round(n * 100) / 100;
export const toDate = (s: string) => new Date(s + "T00:00:00Z");
export const toStr = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (s: string, n: number) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return toStr(d); };
export const dow = (s: string) => toDate(s).getUTCDay(); // 0 = Sunday
export const today = () => { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`; };
export const weekStartOf = (s: string) => addDays(s, -((dow(s) + 6) % 7)); // Monday
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// Sales or MON_SAT: Mon-Sat (Sunday off). Everyone else (MON_FRI): Mon-Fri (Sat & Sun off).
export const isWeeklyOff = (scheduleOrDept: string, s: string) => {
  const d = dow(s);
  return scheduleOrDept === "SALES" || scheduleOrDept === "MON_SAT" ? d === 0 : d === 0 || d === 6;
};

const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
// Net hours = (out - in) - 30 min lunch
export const netHours = (i: string, o: string, lunchMins = 30) => r2(Math.max(0, (toMin(o) - toMin(i) - lunchMins) / 60));
// Comp-off credit: >= 8 net hrs = 1.0, >= 4 net hrs = 0.5
export const compCredit = (h: number) => (h >= 8 ? 1 : h >= 4 ? 0.5 : 0);

export const WEEKLY_TARGET = 48;

// Statutory deductions (adjust to your company / state rules)
export const statutory = (basic: number, gross: number) => ({
  epf: r2(Math.min(basic, 15000) * 0.12), // 12% of basic, wage ceiling 15,000
  pt: gross > 12000 ? 200 : 0, // Gujarat Professional Tax (flat 200)
  tds: 0, // plug in your TDS logic here
});
