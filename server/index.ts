import express from "express";
import cors from "cors";
import { PrismaClient } from "@prisma/client";
import * as L from "./lib";
import { assertCsvFilename, parseCsv, toCsv } from "./csv";
import { AuthUser, UserRole, signToken, verifyPassword, verifyToken } from "./auth";

const prisma = new PrismaClient();
const app = express();
app.use(cors());
app.use(express.json({ limit: "5mb" }));

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const wrap = (fn: any) => (req: any, res: any) =>
  fn(req, res).catch((e: any) => {
    if (!(e instanceof HttpError)) console.error(e);
    res.status(e instanceof HttpError ? e.status : 400).json({ error: e.message });
  });

// ---------- Real-time SSE ----------
const sseClients = new Set<express.Response>();
function emitEvent(topic: string, data: Record<string, unknown> = {}) {
  const payload = `event: sync\ndata: ${JSON.stringify({ topic, ...data, ts: Date.now() })}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch { sseClients.delete(res); }
  }
}

app.get("/api/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  sseClients.add(res);
  req.on("close", () => sseClients.delete(res));
});

// ---------- RBAC Auth Middleware ----------
async function getActor(req: any): Promise<AuthUser> {
  const authHeader = String(req.headers.authorization || "");
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const token = bearer || String(req.query.token || "");
  if (!token) throw new HttpError(401, "Authentication required. Please log in.");
  const decoded = verifyToken(token);
  if (!decoded) throw new HttpError(401, "Session expired or invalid. Please log in again.");
  const user = await prisma.user.findUnique({ where: { id: decoded.id } });
  if (!user) throw new HttpError(401, "User account not found.");
  return {
    id: user.id,
    empCode: user.empCode,
    name: user.name,
    email: user.email,
    role: user.role as UserRole,
    department: user.department,
  };
}

function requireRole(actor: AuthUser, ...roles: UserRole[]) {
  if (!roles.includes(actor.role)) {
    throw new HttpError(403, `Forbidden: requires role ${roles.join(" or ")}.`);
  }
}

function requireHrAdmin(actor: AuthUser) {
  requireRole(actor, "HR_HEAD");
}

function scopedDept(actor: AuthUser, requested?: string): string | undefined {
  if (actor.role === "HR_HEAD") {
    return requested && requested !== "ALL" ? requested.toUpperCase() : undefined;
  }
  const reqUpper = requested ? requested.toUpperCase() : "";
  if (reqUpper && reqUpper !== "ALL" && reqUpper !== actor.department) {
    throw new HttpError(403, `Forbidden: cannot access ${reqUpper} department data.`);
  }
  return actor.department;
}

// ---------- Authentication Endpoints ----------
app.get("/api/auth/demo-accounts", wrap(async (_req: any, res: any) => {
  const users = await prisma.user.findMany({
    select: { empCode: true, name: true, email: true, role: true, department: true },
    orderBy: [{ role: "desc" }, { department: "asc" }],
  });
  res.json(users);
}));

app.post("/api/auth/login", wrap(async (req: any, res: any) => {
  const identifier = String(req.body.email || req.body.identifier || "").trim();
  const password = String(req.body.password || "");
  if (!identifier || !password) throw new HttpError(400, "Email/EmpCode and password are required.");
  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { email: identifier.toLowerCase() },
        { empCode: identifier.toUpperCase() },
      ],
    },
  });
  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new HttpError(401, "Invalid email/employee code or password.");
  }
  const authUser: AuthUser = {
    id: user.id,
    empCode: user.empCode,
    name: user.name,
    email: user.email,
    role: user.role as UserRole,
    department: user.department,
  };
  res.json({ token: signToken(authUser), user: authUser });
}));

app.get("/api/auth/me", wrap(async (req: any, res: any) => {
  res.json(await getActor(req));
}));

app.post("/api/auth/logout", (_req: any, res: any) => {
  res.json({ ok: true });
});

// ---------- Dynamic Rule Helpers ----------
const isLocked = async (date: string) =>
  !!(await prisma.payrollLock.findUnique({ where: { month_year: { month: +date.slice(5, 7), year: +date.slice(0, 4) } } }));

async function getDeptRulesMap() {
  const [depts, defaultRule] = await Promise.all([
    prisma.department.findMany({ include: { shiftRule: true }, orderBy: { id: "asc" } }),
    prisma.shiftRule.findFirst({ where: { isDefault: true } }),
  ]);
  const fallback = defaultRule || { lunchBreakMins: 30, weeklyTargetHours: L.WEEKLY_TARGET, dailyShiftHours: 10, shiftStart: "09:30", shiftEnd: "19:30" };
  const map: Record<string, { workSchedule: string; lunchBreakMins: number; weeklyTargetHours: number; name: string; headEmployeeId: number | null }> = {};
  for (const d of depts) {
    map[d.code] = {
      workSchedule: d.workSchedule,
      lunchBreakMins: d.shiftRule?.lunchBreakMins ?? fallback.lunchBreakMins,
      weeklyTargetHours: d.shiftRule?.weeklyTargetHours ?? fallback.weeklyTargetHours,
      name: d.name,
      headEmployeeId: d.headEmployeeId,
    };
  }
  return map;
}

async function getBalance(employeeId: number, year: number) {
  const existing = await prisma.leaveBalance.findUnique({ where: { employeeId_year: { employeeId, year } } });
  let bal = existing;
  if (!bal) {
    const configs = await prisma.leaveTypeConfig.findMany({ where: { code: { in: ["SL", "CL", "PL"] } } });
    const q = (code: string, def: number) => configs.find((c) => c.code === code)?.annualQuota ?? def;
    bal = await prisma.leaveBalance.create({
      data: { employeeId, year, sickLeaveRemaining: q("SL", 7), casualLeaveRemaining: q("CL", 7), paidLeaveRemaining: q("PL", 18) },
    });
  }
  const customConfigs = await prisma.leaveTypeConfig.findMany({
    where: { isActive: true, code: { notIn: ["SL", "CL", "PL", "COMP_OFF"] } },
  });
  const customBalances: Record<string, number> = {};
  for (const lt of customConfigs) {
    const row = await prisma.customLeaveBalance.upsert({
      where: { employeeId_year_leaveTypeCode: { employeeId, year, leaveTypeCode: lt.code } },
      update: {},
      create: { employeeId, year, leaveTypeCode: lt.code, remaining: lt.annualQuota },
    });
    customBalances[lt.code] = row.remaining;
  }
  return { ...bal, customBalances };
}

// ---------- Weekly benchmark ----------
async function weekly(dept: string | undefined, weekStart: string) {
  const end = L.addDays(weekStart, 6);
  const deptMap = await getDeptRulesMap();
  const emps = await prisma.employee.findMany({
    where: { status: "ACTIVE", ...(dept && dept !== "ALL" ? { department: dept } : {}) },
    orderBy: { empCode: "asc" },
  });
  const logs = await prisma.attendanceLog.findMany({
    where: { employeeId: { in: emps.map((e) => e.id) }, date: { gte: weekStart, lte: end } },
  });
  const inProgress = end >= L.today();
  const rows: any[] = [];
  for (const e of emps) {
    const rule = deptMap[e.department] || { workSchedule: e.department === "SALES" ? "MON_SAT" : "MON_FRI", weeklyTargetHours: L.WEEKLY_TARGET };
    const target = rule.weeklyTargetHours;
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = L.addDays(weekStart, i);
      const log = logs.find((l) => l.employeeId === e.id && l.date === date);
      return { date, hours: log ? log.netWorkingHours : null, status: log?.dayStatus ?? null, off: L.isWeeklyOff(rule.workSchedule, date) };
    });
    const total = L.r2(days.reduce((s, d) => s + (d.hours || 0), 0));
    const shortfall = L.r2(Math.max(0, target - total));
    const flag = !inProgress && total < target; // red flag only - NEVER a salary deduction
    const data = { totalNetHours: total, shortfallHours: shortfall, hasRedWarningFlag: flag };
    const s = await prisma.weeklySummary.upsert({
      where: { employeeId_weekStartDate: { employeeId: e.id, weekStartDate: weekStart } },
      update: data,
      create: { employeeId: e.id, weekStartDate: weekStart, weekEndDate: end, ...data },
    });
    rows.push({ employee: e, days, total, target, shortfall, flag, inProgress, summaryId: s.id, hrReviewed: s.hrReviewed });
  }
  return rows;
}

// ---------- Payroll Computation (reused for generate + real-time sync) ----------
async function computePayrollForMonth(month: number, year: number) {
  const cal = L.daysInMonth(year, month);
  const todayStr = L.today();
  const deptMap = await getDeptRulesMap();
  const holidays = new Set((await prisma.holiday.findMany()).map((h) => h.date));
  const paidStatuses = new Set(
    (await prisma.attendanceStatusConfig.findMany({ where: { isActive: true, countsAsPaid: true } })).map((s) => s.code)
  );
  const emps = await prisma.employee.findMany({ where: { status: "ACTIVE" } });
  const first = `${year}-${L.pad(month)}-01`, last = `${year}-${L.pad(month)}-${L.pad(cal)}`;
  for (const e of emps) {
    const rule = deptMap[e.department] || { workSchedule: e.department === "SALES" ? "MON_SAT" : "MON_FRI" };
    const logs = await prisma.attendanceLog.findMany({ where: { employeeId: e.id, date: { gte: first, lte: last } } });
    const workedOrPaid = new Set(
      logs.filter((l) => l.punchIn !== null || paidStatuses.has(l.dayStatus)).map((l) => l.date)
    );
    const leaves = await prisma.leaveRequest.findMany({
      where: { employeeId: e.id, status: "APPROVED", type: { not: "COMP_EARN" }, fromDate: { lte: last }, toDate: { gte: first } },
    });
    const leaveDates = new Set<string>();
    leaves.forEach((l) => { for (let d = l.fromDate; d <= l.toDate; d = L.addDays(d, 1)) leaveDates.add(d); });
    let lop = 0;
    for (let i = 0; i < cal; i++) {
      const date = `${year}-${L.pad(month)}-${L.pad(i + 1)}`;
      if (date < e.joiningDate || date >= todayStr) continue;
      if (L.isWeeklyOff(rule.workSchedule, date) || holidays.has(date) || workedOrPaid.has(date) || leaveDates.has(date)) continue;
      lop++;
    }
    const perDay = e.monthlyGrossSalary / cal;
    const lopDeduction = L.r2(perDay * lop);
    const grossEarned = L.r2(e.monthlyGrossSalary - lopDeduction);
    const st = L.statutory(e.basicSalary, e.monthlyGrossSalary);
    const net = L.r2(grossEarned - st.epf - st.pt - st.tds);
    const data = { calendarDays: cal, paidDays: cal - lop, lopDays: lop, lopDeduction, grossEarned, epfDeduction: st.epf, ptDeduction: st.pt, tdsDeduction: st.tds, netPayable: net };
    await prisma.payroll.upsert({ where: { employeeId_month_year: { employeeId: e.id, month, year } }, update: data, create: { employeeId: e.id, month, year, ...data } });
  }
}

async function syncAffectedPayrolls(fromDate: string, toDate: string) {
  const seen = new Set<string>();
  for (let d = fromDate; d <= toDate; d = L.addDays(d, 1)) {
    const ym = d.slice(0, 7);
    if (seen.has(ym)) continue;
    seen.add(ym);
    const year = +d.slice(0, 4), month = +d.slice(5, 7);
    const lock = await prisma.payrollLock.findUnique({ where: { month_year: { month, year } } });
    if (lock) continue;
    const existingCount = await prisma.payroll.count({ where: { month, year } });
    if (existingCount > 0) await computePayrollForMonth(month, year);
  }
}

// ---------- Dynamic Config & Admin Settings ----------
app.get("/api/config", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  const dept = scopedDept(actor);
  const empWhere: any = { status: "ACTIVE", ...(dept ? { department: dept } : {}) };
  if (actor.role === "EMPLOYEE") empWhere.empCode = actor.empCode;

  const [departments, shiftRules, leaveTypes, customFields, attendanceStatuses, employees] = await Promise.all([
    prisma.department.findMany({ where: { isActive: true }, include: { shiftRule: true }, orderBy: { id: "asc" } }),
    prisma.shiftRule.findMany({ orderBy: { id: "asc" } }),
    prisma.leaveTypeConfig.findMany({ where: { isActive: true }, orderBy: { id: "asc" } }),
    prisma.customField.findMany({ where: { isActive: true }, orderBy: { id: "asc" } }),
    prisma.attendanceStatusConfig.findMany({ where: { isActive: true }, orderBy: { id: "asc" } }),
    prisma.employee.findMany({ where: empWhere, select: { id: true, empCode: true, fullName: true, department: true, designation: true }, orderBy: { empCode: "asc" } }),
  ]);
  res.json({ departments, shiftRules, leaveTypes, customFields, attendanceStatuses, employees });
}));

app.post("/api/admin/departments", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { code, name, workSchedule, shiftRuleId, headEmployeeId } = req.body;
  if (!name?.trim()) throw new Error("Department name is required.");
  const cleanCode = (code || name).trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (!cleanCode) throw new Error("Valid department code is required.");
  const dept = await prisma.department.create({
    data: {
      code: cleanCode,
      name: name.trim(),
      workSchedule: workSchedule === "MON_SAT" ? "MON_SAT" : "MON_FRI",
      shiftRuleId: shiftRuleId ? +shiftRuleId : null,
      headEmployeeId: headEmployeeId ? +headEmployeeId : null,
    },
  });
  emitEvent("config");
  res.json(dept);
}));

app.put("/api/admin/departments/:id", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { name, workSchedule, shiftRuleId, headEmployeeId } = req.body;
  const dept = await prisma.department.update({
    where: { id: +req.params.id },
    data: {
      ...(name !== undefined ? { name: name.trim() } : {}),
      ...(workSchedule !== undefined ? { workSchedule: workSchedule === "MON_SAT" ? "MON_SAT" : "MON_FRI" } : {}),
      shiftRuleId: shiftRuleId ? +shiftRuleId : null,
      headEmployeeId: headEmployeeId ? +headEmployeeId : null,
    },
  });
  emitEvent("config");
  res.json(dept);
}));

app.delete("/api/admin/departments/:id", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const dept = await prisma.department.update({ where: { id: +req.params.id }, data: { isActive: false } });
  emitEvent("config");
  res.json(dept);
}));

app.post("/api/admin/shift-rules", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { name, shiftStart, shiftEnd, dailyShiftHours, lunchBreakMins, weeklyTargetHours, isDefault } = req.body;
  if (!name?.trim()) throw new Error("Shift rule name is required.");
  if (isDefault) await prisma.shiftRule.updateMany({ data: { isDefault: false } });
  const rule = await prisma.shiftRule.create({
    data: {
      name: name.trim(),
      shiftStart: shiftStart || "09:30",
      shiftEnd: shiftEnd || "19:30",
      dailyShiftHours: +dailyShiftHours || 10,
      lunchBreakMins: +lunchBreakMins >= 0 ? +lunchBreakMins : 30,
      weeklyTargetHours: +weeklyTargetHours || 48,
      isDefault: !!isDefault,
    },
  });
  emitEvent("config");
  res.json(rule);
}));

app.put("/api/admin/shift-rules/:id", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { name, shiftStart, shiftEnd, dailyShiftHours, lunchBreakMins, weeklyTargetHours, isDefault } = req.body;
  if (isDefault) await prisma.shiftRule.updateMany({ data: { isDefault: false } });
  const rule = await prisma.shiftRule.update({
    where: { id: +req.params.id },
    data: {
      name: name.trim(),
      shiftStart: shiftStart || "09:30",
      shiftEnd: shiftEnd || "19:30",
      dailyShiftHours: +dailyShiftHours || 10,
      lunchBreakMins: +lunchBreakMins >= 0 ? +lunchBreakMins : 30,
      weeklyTargetHours: +weeklyTargetHours || 48,
      isDefault: !!isDefault,
    },
  });
  emitEvent("config");
  res.json(rule);
}));

app.delete("/api/admin/shift-rules/:id", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const id = +req.params.id;
  await prisma.department.updateMany({ where: { shiftRuleId: id }, data: { shiftRuleId: null } });
  await prisma.shiftRule.delete({ where: { id } });
  emitEvent("config");
  res.json({ ok: true });
}));

app.post("/api/admin/leave-types", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { code, name, annualQuota, isPaid } = req.body;
  if (!name?.trim()) throw new Error("Leave type name is required.");
  const cleanCode = (code || name).trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (!cleanCode || cleanCode === "COMP_EARN") throw new Error("Invalid leave type code.");
  const lt = await prisma.leaveTypeConfig.create({
    data: { code: cleanCode, name: name.trim(), annualQuota: +annualQuota || 0, isPaid: isPaid !== false },
  });
  // Also add an attendance status option for this leave type if not already present
  await prisma.attendanceStatusConfig.upsert({
    where: { code: cleanCode },
    update: { label: name.trim(), isActive: true },
    create: { code: cleanCode, label: name.trim(), countsAsPaid: isPaid !== false, color: "amber" },
  });
  emitEvent("config");
  res.json(lt);
}));

app.put("/api/admin/leave-types/:id", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { name, annualQuota, isPaid } = req.body;
  const lt = await prisma.leaveTypeConfig.update({
    where: { id: +req.params.id },
    data: { name: name.trim(), annualQuota: +annualQuota || 0, isPaid: isPaid !== false },
  });
  emitEvent("config");
  res.json(lt);
}));

app.delete("/api/admin/leave-types/:id", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const existing = await prisma.leaveTypeConfig.findUniqueOrThrow({ where: { id: +req.params.id } });
  if (existing.isSystem) throw new Error("System leave types cannot be deleted; you can edit their quota instead.");
  await prisma.leaveTypeConfig.update({ where: { id: existing.id }, data: { isActive: false } });
  emitEvent("config");
  res.json({ ok: true });
}));

app.post("/api/admin/custom-fields", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { key, label, fieldType, options } = req.body;
  if (!label?.trim()) throw new Error("Field label is required.");
  const cleanKey = (key || label).trim().replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "");
  const optsArray = Array.isArray(options)
    ? options
    : String(options || "").split(",").map((s) => s.trim()).filter(Boolean);
  const cf = await prisma.customField.create({
    data: { entity: "EMPLOYEE", key: cleanKey, label: label.trim(), fieldType: fieldType || "TEXT", optionsJson: JSON.stringify(optsArray) },
  });
  emitEvent("config");
  res.json(cf);
}));

app.delete("/api/admin/custom-fields/:id", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  await prisma.customField.update({ where: { id: +req.params.id }, data: { isActive: false } });
  emitEvent("config");
  res.json({ ok: true });
}));

app.post("/api/admin/attendance-statuses", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { code, label, countsAsPaid, color } = req.body;
  if (!label?.trim()) throw new Error("Status label is required.");
  const cleanCode = (code || label).trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
  const st = await prisma.attendanceStatusConfig.create({
    data: { code: cleanCode, label: label.trim(), countsAsPaid: countsAsPaid !== false, color: color || "slate" },
  });
  emitEvent("config");
  res.json(st);
}));

app.delete("/api/admin/attendance-statuses/:id", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const existing = await prisma.attendanceStatusConfig.findUniqueOrThrow({ where: { id: +req.params.id } });
  if (existing.isSystem) throw new Error("System attendance statuses cannot be deleted.");
  await prisma.attendanceStatusConfig.update({ where: { id: existing.id }, data: { isActive: false } });
  emitEvent("config");
  res.json({ ok: true });
}));

async function upsertEmployeeRecord(
  input: {
    empCode: string;
    fullName: string;
    department: string;
    designation?: string;
    monthlyGrossSalary: number;
    basicSalary?: number;
    hra?: number;
    allowances?: number;
    joiningDate?: string;
    customFields?: Record<string, string>;
  },
  validDepts: Set<string>,
  year: number
) {
  const empCode = input.empCode.trim().toUpperCase();
  const fullName = input.fullName.trim();
  const department = input.department.trim().toUpperCase();
  const gross = Number(input.monthlyGrossSalary);
  if (!empCode || !fullName || !department || !Number.isFinite(gross) || gross <= 0) {
    throw new Error("empCode, fullName, department, and positive monthlyGrossSalary are required.");
  }
  if (!validDepts.has(department)) {
    throw new Error(`Unknown department '${department}'. Add it in Admin Settings first.`);
  }
  const basic = Number(input.basicSalary) || Math.round(gross * 0.5);
  const hra = Number(input.hra) || Math.round(gross * 0.2);
  const allowances = Number(input.allowances) || gross - basic - hra;
  const payload = {
    fullName,
    department,
    designation: input.designation?.trim() || "Staff",
    monthlyGrossSalary: gross,
    basicSalary: basic,
    hra,
    allowances,
    joiningDate: input.joiningDate?.trim() || L.today(),
    customFieldsJson: JSON.stringify(input.customFields || {}),
  };
  const emp = await prisma.employee.upsert({
    where: { empCode },
    update: payload,
    create: { empCode, ...payload },
  });
  await getBalance(emp.id, year);
  return emp;
}

app.post("/api/admin/employees", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { empCode, fullName, department, designation, monthlyGrossSalary, basicSalary, hra, allowances, joiningDate, customFields } = req.body;
  const cleanCode = String(empCode || "").trim().toUpperCase();
  if (!cleanCode) throw new Error("Employee code is required.");
  const existing = await prisma.employee.findUnique({ where: { empCode: cleanCode } });
  if (existing) throw new Error(`Employee code ${cleanCode} already exists.`);
  const validDepts = new Set((await prisma.department.findMany({ where: { isActive: true } })).map((d) => d.code));
  const emp = await upsertEmployeeRecord(
    { empCode: cleanCode, fullName, department, designation, monthlyGrossSalary, basicSalary, hra, allowances, joiningDate, customFields },
    validDepts,
    new Date().getFullYear()
  );
  emitEvent("employees");
  emitEvent("dashboard");
  res.json(emp);
}));

app.put("/api/admin/employees/:id", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { fullName, department, designation, monthlyGrossSalary, joiningDate, status, customFields } = req.body;
  const gross = monthlyGrossSalary ? +monthlyGrossSalary : undefined;
  const emp = await prisma.employee.update({
    where: { id: +req.params.id },
    data: {
      ...(fullName ? { fullName: fullName.trim() } : {}),
      ...(department ? { department } : {}),
      ...(designation ? { designation: designation.trim() } : {}),
      ...(gross ? { monthlyGrossSalary: gross, basicSalary: Math.round(gross * 0.5), hra: Math.round(gross * 0.2), allowances: gross - Math.round(gross * 0.5) - Math.round(gross * 0.2) } : {}),
      ...(joiningDate ? { joiningDate } : {}),
      ...(status ? { status } : {}),
      ...(customFields !== undefined ? { customFieldsJson: JSON.stringify(customFields) } : {}),
    },
  });
  emitEvent("employees");
  emitEvent("dashboard");
  res.json(emp);
}));

app.delete("/api/admin/employees/:id", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const id = +req.params.id;
  const emp = await prisma.employee.findUniqueOrThrow({ where: { id } });
  await prisma.$transaction([
    prisma.department.updateMany({ where: { headEmployeeId: id }, data: { headEmployeeId: null } }),
    prisma.payroll.deleteMany({ where: { employeeId: id } }),
    prisma.leaveRequest.deleteMany({ where: { employeeId: id } }),
    prisma.weeklySummary.deleteMany({ where: { employeeId: id } }),
    prisma.attendanceLog.deleteMany({ where: { employeeId: id } }),
    prisma.customLeaveBalance.deleteMany({ where: { employeeId: id } }),
    prisma.leaveBalance.deleteMany({ where: { employeeId: id } }),
    prisma.employee.delete({ where: { id } }),
  ]);
  emitEvent("employees");
  emitEvent("dashboard");
  emitEvent("attendance");
  emitEvent("leaves");
  emitEvent("payroll");
  emitEvent("config");
  res.json({ ok: true, deleted: emp.empCode });
}));

// ---------- Employees / Dashboard / Warnings CSV ----------
function empScopeWhere(actor: AuthUser, requestedDept?: string) {
  const dept = scopedDept(actor, requestedDept);
  if (actor.role === "EMPLOYEE") return { empCode: actor.empCode };
  return dept ? { department: dept } : {};
}

app.get("/api/employees", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  res.json(await prisma.employee.findMany({ where: empScopeWhere(actor, req.query.dept as string), orderBy: { empCode: "asc" } }));
}));

app.get("/api/dashboard", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  const dept = scopedDept(actor);
  const lastWeek = L.addDays(L.weekStartOf(L.today()), -7);
  const allRows = await weekly(dept, lastWeek);
  const rows = actor.role === "EMPLOYEE" ? allRows.filter((r) => r.employee.empCode === actor.empCode) : allRows;
  const emps = await prisma.employee.findMany({
    where: { status: "ACTIVE", ...(actor.role === "EMPLOYEE" ? { empCode: actor.empCode } : dept ? { department: dept } : {}) },
  });
  const headcount: Record<string, number> = {};
  emps.forEach((e) => (headcount[e.department] = (headcount[e.department] || 0) + 1));
  const empFilter = actor.role === "EMPLOYEE"
    ? { employee: { empCode: actor.empCode } }
    : dept ? { employee: { department: dept } } : {};
  res.json({
    role: actor.role,
    deptCode: actor.department,
    totalEmployees: emps.length,
    headcount,
    pendingLeaves: await prisma.leaveRequest.count({ where: { status: "PENDING", type: { not: "COMP_EARN" }, ...empFilter } }),
    pendingCompOff: await prisma.leaveRequest.count({ where: { status: "PENDING", type: "COMP_EARN", ...empFilter } }),
    warningWeek: lastWeek,
    warnings: rows.filter((r) => r.flag).map((r) => ({ empCode: r.employee.empCode, name: r.employee.fullName, dept: r.employee.department, total: r.total, target: r.target, shortfall: r.shortfall, hrReviewed: r.hrReviewed })),
  });
}));

app.get("/api/warnings/csv", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  const dept = scopedDept(actor);
  const lastWeek = L.addDays(L.weekStartOf(L.today()), -7);
  const allRows = (await weekly(dept, lastWeek)).filter((r) => r.flag);
  const rows = actor.role === "EMPLOYEE" ? allRows.filter((r) => r.employee.empCode === actor.empCode) : allRows;
  const csv = toCsv(
    ["WeekStart", "EmpCode", "EmployeeName", "Department", "TotalNetHours", "WeeklyTargetHours", "ShortfallHours", "HRReviewed"],
    rows.map((r) => [lastWeek, r.employee.empCode, r.employee.fullName, r.employee.department, r.total, r.target, r.shortfall, r.hrReviewed ? "Yes" : "No"])
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename=shortfall-warnings-${lastWeek}.csv`);
  res.send(csv);
}));

// ---------- Attendance & Attendance CSV ----------
app.get("/api/attendance/grid", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  const dept = scopedDept(actor, req.query.dept as string);
  const rows = await weekly(dept, req.query.weekStart as string);
  res.json(actor.role === "EMPLOYEE" ? rows.filter((r) => r.employee.empCode === actor.empCode) : rows);
}));

app.get("/api/attendance/csv", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  const dept = scopedDept(actor, req.query.dept as string);
  const weekStart = req.query.weekStart as string;
  const allRows = await weekly(dept, weekStart);
  const rows = actor.role === "EMPLOYEE" ? allRows.filter((r) => r.employee.empCode === actor.empCode) : allRows;
  const dayHeaders = Array.from({ length: 7 }, (_, i) => L.addDays(weekStart, i));
  const csv = toCsv(
    ["EmpCode", "Name", "Department", ...dayHeaders, "WeeklyTotal", "Target", "Shortfall", "WarningFlag", "HRReviewed"],
    rows.map((r) => [
      r.employee.empCode,
      r.employee.fullName,
      r.employee.department,
      ...r.days.map((d: any) => (d.hours !== null ? d.hours : d.off ? "Off" : d.status || "-")),
      r.total,
      r.target,
      r.shortfall,
      r.flag ? "YES" : "NO",
      r.hrReviewed ? "Yes" : "No",
    ])
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename=attendance-${weekStart}.csv`);
  res.send(csv);
}));

app.post("/api/weekly/:id/review", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  requireRole(actor, "HR_HEAD", "DEPT_HEAD");
  const summary = await prisma.weeklySummary.findUniqueOrThrow({ where: { id: +req.params.id }, include: { employee: true } });
  if (actor.role === "DEPT_HEAD" && summary.employee.department !== actor.department) {
    throw new HttpError(403, "Forbidden: cannot review another department's summary.");
  }
  const updated = await prisma.weeklySummary.update({ where: { id: summary.id }, data: { hrReviewed: !!req.body.reviewed } });
  emitEvent("attendance");
  res.json(updated);
}));

app.post("/api/attendance", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  const { employeeId, date, punchIn, punchOut, dayStatus: requestedStatus } = req.body;
  if (!employeeId || !date) throw new Error("Employee and date are required.");
  if (await isLocked(date)) throw new Error("Attendance for this month is locked by HR.");
  const emp = await prisma.employee.findUniqueOrThrow({ where: { id: +employeeId } });
  if (actor.role === "EMPLOYEE" && emp.empCode !== actor.empCode) {
    throw new HttpError(403, "Forbidden: can only log your own attendance.");
  }
  if (actor.role === "DEPT_HEAD" && emp.department !== actor.department) {
    throw new HttpError(403, "Forbidden: Department Head can only log attendance for their own team.");
  }
  const deptMap = await getDeptRulesMap();
  const rule = deptMap[emp.department] || { workSchedule: "MON_FRI", lunchBreakMins: 30 };
  const hol = await prisma.holiday.findUnique({ where: { date } });
  const off = L.isWeeklyOff(rule.workSchedule, date);

  const hasPunches = !!(punchIn && punchOut);
  if (!hasPunches && !requestedStatus) throw new Error("Provide Punch In/Out times or select an Attendance Status.");
  const net = hasPunches ? L.netHours(punchIn, punchOut, rule.lunchBreakMins) : 0;
  const dayStatus = requestedStatus || (hol ? "HOLIDAY" : off ? "WEEKLY_OFF" : "PRESENT");
  const data = {
    punchIn: hasPunches ? punchIn : null,
    punchOut: hasPunches ? punchOut : null,
    netWorkingHours: net,
    dayStatus,
    lunchDeductionMins: rule.lunchBreakMins,
  };
  const log = await prisma.attendanceLog.upsert({
    where: { employeeId_date: { employeeId: emp.id, date } },
    update: data,
    create: { employeeId: emp.id, date, ...data },
  });
  await prisma.leaveRequest.deleteMany({ where: { employeeId: emp.id, type: "COMP_EARN", fromDate: date, status: "PENDING" } });
  const credit = hasPunches && (off || hol) ? L.compCredit(net) : 0;
  if (credit > 0) {
    await prisma.leaveRequest.create({
      data: { employeeId: emp.id, type: "COMP_EARN", fromDate: date, toDate: date, days: credit, reason: `Worked ${net} net hrs on ${hol ? "holiday" : "weekly off"}` },
    });
  }
  await syncAffectedPayrolls(date, date);
  emitEvent("attendance");
  if (credit > 0) emitEvent("leaves");
  emitEvent("payroll");
  res.json({ log, compOffCredit: credit });
}));

// ---------- Leaves, Comp-Off, & Leaves CSV ----------
app.get("/api/balances", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  const dept = scopedDept(actor);
  const year = new Date().getFullYear();
  const emps = await prisma.employee.findMany({
    where: { status: "ACTIVE", ...(actor.role === "EMPLOYEE" ? { empCode: actor.empCode } : dept ? { department: dept } : {}) },
    orderBy: { empCode: "asc" },
  });
  const out = [];
  for (const e of emps) out.push({ employee: e, balance: await getBalance(e.id, year) });
  res.json(out);
}));

app.get("/api/leaves", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  const dept = scopedDept(actor);
  res.json(
    await prisma.leaveRequest.findMany({
      where: actor.role === "EMPLOYEE" ? { employee: { empCode: actor.empCode } } : dept ? { employee: { department: dept } } : {},
      include: { employee: true, reviewedBy: { select: { id: true, empCode: true, name: true, role: true, department: true } } },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    })
  );
}));

app.get("/api/leaves/csv", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  const dept = scopedDept(actor);
  const reqs = await prisma.leaveRequest.findMany({
    where: actor.role === "EMPLOYEE" ? { employee: { empCode: actor.empCode } } : dept ? { employee: { department: dept } } : {},
    include: { employee: true, reviewedBy: { select: { name: true, role: true, department: true } } },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
  const csv = toCsv(
    ["ID", "EmpCode", "EmployeeName", "Department", "Type", "FromDate", "ToDate", "Days", "RequestReason", "Status", "DeclineReason", "DecisionRemark", "ReviewedBy", "ReviewedAt"],
    reqs.map((r) => [r.id, r.employee.empCode, r.employee.fullName, r.employee.department, r.type, r.fromDate, r.toDate, r.days, r.reason, r.status, r.declineReason || "", r.decisionRemark, r.reviewedBy?.name || r.decidedBy, r.reviewedAt ? r.reviewedAt.toISOString() : ""])
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=leave-requests.csv");
  res.send(csv);
}));

app.post("/api/leaves", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  const { employeeId, type, fromDate, toDate, reason } = req.body;
  const cleanReason = String(reason || "").trim();
  if (!cleanReason) throw new HttpError(400, "Leave reason is mandatory");
  if (cleanReason.length < 10) throw new HttpError(400, "Leave reason must be at least 10 characters");
  const validTypes = new Set((await prisma.leaveTypeConfig.findMany({ where: { isActive: true } })).map((t) => t.code));
  if (!validTypes.has(type)) throw new Error(`Invalid leave type: ${type}`);
  if (!fromDate || !toDate || toDate < fromDate) throw new Error("To-date cannot be before from-date.");
  const emp = await prisma.employee.findUniqueOrThrow({ where: { id: +employeeId } });
  if (actor.role === "EMPLOYEE" && emp.empCode !== actor.empCode) {
    throw new HttpError(403, "Forbidden: you can only submit leave requests for yourself.");
  }
  if (actor.role === "DEPT_HEAD" && emp.department !== actor.department) {
    throw new HttpError(403, "Forbidden: Department Head can only submit leave for their own team.");
  }
  const deptMap = await getDeptRulesMap();
  const schedule = deptMap[emp.department]?.workSchedule || (emp.department === "SALES" ? "MON_SAT" : "MON_FRI");
  const holidays = new Set((await prisma.holiday.findMany()).map((h) => h.date));
  let days = 0;
  for (let d = fromDate; d <= toDate; d = L.addDays(d, 1)) if (!L.isWeeklyOff(schedule, d) && !holidays.has(d)) days++;
  if (days === 0) throw new Error("Selected dates are all weekly offs / holidays.");
  const created = await prisma.leaveRequest.create({
    data: { employeeId: emp.id, department: emp.department, type, fromDate, toDate, days, reason: cleanReason },
  });
  emitEvent("leaves");
  res.json(created);
}));

app.post("/api/leaves/:id/decision", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  requireRole(actor, "HR_HEAD", "DEPT_HEAD");
  const lr = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: +req.params.id }, include: { employee: true } });
  if (actor.role === "DEPT_HEAD" && lr.employee.department !== actor.department) {
    throw new HttpError(403, `Forbidden: Only HR Head or ${lr.employee.department} Head can decide this request.`);
  }
  if (lr.status !== "PENDING") throw new Error("Already decided.");
  const decidedBy = `${actor.name} (${actor.role === "HR_HEAD" ? "HR Head" : `${actor.department} Head`})`;
  const now = new Date();

  if (!req.body.approve) {
    const cleanDecline = String(req.body.declineReason ?? req.body.remark ?? "").trim();
    if (!cleanDecline) throw new HttpError(400, "Rejection reason is required to decline a leave");
    if (cleanDecline.length < 10) throw new HttpError(400, "Rejection reason must be at least 10 characters");
    const declined = await prisma.leaveRequest.update({
      where: { id: lr.id },
      data: {
        status: "DECLINED",
        reviewedById: actor.id,
        declineReason: cleanDecline,
        decisionRemark: cleanDecline,
        decidedBy,
        reviewedAt: now,
      },
    });
    await syncAffectedPayrolls(lr.fromDate, lr.toDate);
    emitEvent("leaves");
    emitEvent("payroll");
    return res.json(declined);
  }

  const remark = String(req.body.remark || "").trim();
  const year = +lr.fromDate.slice(0, 4);
  const bal = await getBalance(lr.employeeId, year);
  const field: Record<string, string> = { SL: "sickLeaveRemaining", CL: "casualLeaveRemaining", PL: "paidLeaveRemaining", COMP_OFF: "compOffBalance" };

  if (lr.type === "COMP_EARN") {
    await prisma.leaveBalance.update({ where: { id: bal.id }, data: { compOffBalance: bal.compOffBalance + lr.days } });
    await prisma.attendanceLog.updateMany({ where: { employeeId: lr.employeeId, date: lr.fromDate }, data: { isCompOffEarned: true } });
  } else if (field[lr.type]) {
    const f = field[lr.type];
    const current = (bal as any)[f];
    if (current < lr.days) throw new Error(`Insufficient balance (${current} left, ${lr.days} requested)`);
    await prisma.leaveBalance.update({ where: { id: bal.id }, data: { [f]: current - lr.days } });
  } else {
    const custom = await prisma.customLeaveBalance.findUnique({
      where: { employeeId_year_leaveTypeCode: { employeeId: lr.employeeId, year, leaveTypeCode: lr.type } },
    });
    const current = custom?.remaining ?? 0;
    if (current < lr.days) throw new Error(`Insufficient ${lr.type} balance (${current} left, ${lr.days} requested)`);
    await prisma.customLeaveBalance.update({
      where: { employeeId_year_leaveTypeCode: { employeeId: lr.employeeId, year, leaveTypeCode: lr.type } },
      data: { remaining: current - lr.days },
    });
  }

  // Reflect approved paid leave days immediately on attendance calendar where no punch exists
  if (lr.type !== "COMP_EARN") {
    const deptMap = await getDeptRulesMap();
    const schedule = deptMap[lr.employee.department]?.workSchedule || "MON_FRI";
    const holidays = new Set((await prisma.holiday.findMany()).map((h) => h.date));
    for (let d = lr.fromDate; d <= lr.toDate; d = L.addDays(d, 1)) {
      if (L.isWeeklyOff(schedule, d) || holidays.has(d)) continue;
      const existingLog = await prisma.attendanceLog.findUnique({ where: { employeeId_date: { employeeId: lr.employeeId, date: d } } });
      if (!existingLog) {
        await prisma.attendanceLog.create({
          data: { employeeId: lr.employeeId, date: d, netWorkingHours: 0, dayStatus: lr.type, lunchDeductionMins: 0 },
        });
      }
    }
  }

  const approved = await prisma.leaveRequest.update({
    where: { id: lr.id },
    data: { status: "APPROVED", reviewedById: actor.id, decisionRemark: remark, decidedBy, reviewedAt: now },
  });
  await syncAffectedPayrolls(lr.fromDate, lr.toDate);
  emitEvent("leaves");
  emitEvent("attendance");
  emitEvent("payroll");
  res.json(approved);
}));

// ---------- HR Head Exclusive Global Activity & Audit Log ----------
app.get("/api/hr/leave-activity", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  requireRole(actor, "HR_HEAD");
  const dept = req.query.dept && req.query.dept !== "ALL" ? String(req.query.dept).toUpperCase() : undefined;
  const status = req.query.status && req.query.status !== "ALL" ? String(req.query.status).toUpperCase() : undefined;
  const rows = await prisma.leaveRequest.findMany({
    where: {
      ...(dept ? { employee: { department: dept } } : {}),
      ...(status ? { status } : {}),
    },
    include: {
      employee: { select: { id: true, empCode: true, fullName: true, department: true, designation: true } },
      reviewedBy: { select: { id: true, empCode: true, name: true, email: true, role: true, department: true } },
    },
    orderBy: [{ reviewedAt: "desc" }, { createdAt: "desc" }],
  });
  res.json(rows);
}));

app.get("/api/hr/leave-activity/csv", wrap(async (req: any, res: any) => {
  const actor = await getActor(req);
  requireRole(actor, "HR_HEAD");
  const dept = req.query.dept && req.query.dept !== "ALL" ? String(req.query.dept).toUpperCase() : undefined;
  const status = req.query.status && req.query.status !== "ALL" ? String(req.query.status).toUpperCase() : undefined;
  const rows = await prisma.leaveRequest.findMany({
    where: {
      ...(dept ? { employee: { department: dept } } : {}),
      ...(status ? { status } : {}),
    },
    include: {
      employee: { select: { empCode: true, fullName: true, department: true } },
      reviewedBy: { select: { name: true, role: true, department: true } },
    },
    orderBy: [{ reviewedAt: "desc" }, { createdAt: "desc" }],
  });
  const csv = toCsv(
    ["RequestID", "EmpCode", "EmployeeName", "Department", "LeaveType", "FromDate", "ToDate", "Days", "LeaveReason", "Status", "ReviewedBy", "ReviewerRole", "DeclineReason", "ActionTimestamp", "SubmittedAt"],
    rows.map((r) => [
      r.id,
      r.employee.empCode,
      r.employee.fullName,
      r.employee.department,
      r.type,
      r.fromDate,
      r.toDate,
      r.days,
      r.reason,
      r.status,
      r.reviewedBy?.name || r.decidedBy || "",
      r.reviewedBy?.role || "",
      r.declineReason || "",
      r.reviewedAt ? r.reviewedAt.toISOString() : "",
      r.createdAt.toISOString(),
    ])
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=hr-global-leave-activity.csv");
  res.send(csv);
}));

// ---------- Payroll (HR Admin Only) ----------
app.get("/api/payroll/status", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const lock = await prisma.payrollLock.findUnique({ where: { month_year: { month: +req.query.month, year: +req.query.year } } });
  res.json({ locked: !!lock, lockedAt: lock?.lockedAt });
}));

app.post("/api/payroll/lock", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { month, year } = req.body;
  await prisma.payrollLock.upsert({ where: { month_year: { month, year } }, update: {}, create: { month, year } });
  emitEvent("payroll");
  res.json({ locked: true });
}));

app.post("/api/payroll/unlock", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  await prisma.payrollLock.deleteMany({ where: { month: req.body.month, year: req.body.year } });
  emitEvent("payroll");
  res.json({ locked: false });
}));

app.post("/api/payroll/generate", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  await computePayrollForMonth(+req.body.month, +req.body.year);
  emitEvent("payroll");
  res.json({ ok: true });
}));

app.get("/api/payroll", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  res.json(
    await prisma.payroll.findMany({
      where: { month: +req.query.month, year: +req.query.year },
      include: { employee: true },
      orderBy: { employee: { empCode: "asc" } },
    })
  );
}));

app.get("/api/payroll/csv", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const rows = await prisma.payroll.findMany({
    where: { month: +req.query.month, year: +req.query.year },
    include: { employee: true },
    orderBy: { employee: { empCode: "asc" } },
  });
  const csv = toCsv(
    ["EmpCode", "Name", "Department", "Gross", "CalendarDays", "PaidDays", "LOPDays", "LOPDeduction", "EPF", "PT", "TDS", "NetPayable", "PayoutStatus"],
    rows.map((p) => [p.employee.empCode, p.employee.fullName, p.employee.department, p.employee.monthlyGrossSalary, p.calendarDays, p.paidDays, p.lopDays, p.lopDeduction, p.epfDeduction, p.ptDeduction, p.tdsDeduction, p.netPayable, p.payoutStatus])
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename=payroll-${req.query.year}-${req.query.month}.csv`);
  res.send(csv);
}));

app.post("/api/payroll/mark-paid", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  await prisma.payroll.updateMany({ where: { month: req.body.month, year: req.body.year }, data: { payoutStatus: "PAID" } });
  emitEvent("payroll");
  res.json({ ok: true });
}));

// ---------- Strict CSV-Only Bulk Import & Sample Templates (HR Admin Only) ----------
app.get("/api/templates/employees.csv", wrap(async (_req: any, res: any) => {
  const customFields = await prisma.customField.findMany({ where: { isActive: true, entity: "EMPLOYEE" }, orderBy: { id: "asc" } });
  const headers = ["empCode", "fullName", "department", "designation", "monthlyGrossSalary", "basicSalary", "hra", "allowances", "joiningDate", ...customFields.map((f) => f.key)];
  const sample = ["EMP013", "Kiran Bhatia", "DESIGN", "Visual Designer", "50000", "25000", "10000", "15000", "2026-01-15", ...customFields.map(() => "Hybrid")];
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=employees-template.csv");
  res.send(toCsv(headers, [sample]));
}));

app.get("/api/templates/attendance.csv", wrap(async (_req: any, res: any) => {
  const todayStr = L.today();
  const csv = toCsv(
    ["empCode", "date", "punchIn", "punchOut", "dayStatus"],
    [
      ["EMP010", todayStr, "09:30", "19:30", "PRESENT"],
      ["EMP011", todayStr, "09:30", "19:45", "WFH"],
    ]
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=attendance-template.csv");
  res.send(csv);
}));

app.post("/api/import/employees", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { filename, csvText } = req.body;
  assertCsvFilename(filename);
  const { headers, rows } = parseCsv(String(csvText || ""));
  const required = ["empCode", "fullName", "department", "designation", "monthlyGrossSalary"];
  for (const col of required) if (!headers.includes(col)) throw new Error(`Missing required CSV column: ${col}`);

  const customFields = await prisma.customField.findMany({ where: { isActive: true, entity: "EMPLOYEE" } });
  const validDepts = new Set((await prisma.department.findMany({ where: { isActive: true } })).map((d) => d.code));
  const year = new Date().getFullYear();
  let imported = 0;
  const errors: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNum = i + 2;
    try {
      const customObj: Record<string, string> = {};
      for (const cf of customFields) if (r[cf.key] !== undefined && r[cf.key] !== "") customObj[cf.key] = r[cf.key];
      await upsertEmployeeRecord(
        {
          empCode: r.empCode || "",
          fullName: r.fullName || "",
          department: r.department || "",
          designation: r.designation,
          monthlyGrossSalary: Number(r.monthlyGrossSalary),
          basicSalary: Number(r.basicSalary) || undefined,
          hra: Number(r.hra) || undefined,
          allowances: Number(r.allowances) || undefined,
          joiningDate: r.joiningDate,
          customFields: customObj,
        },
        validDepts,
        year
      );
      imported++;
    } catch (e: any) {
      errors.push(`Row ${rowNum}: ${e.message}`);
    }
  }
  emitEvent("employees");
  emitEvent("dashboard");
  res.json({ imported, errors });
}));

app.post("/api/import/attendance", wrap(async (req: any, res: any) => {
  requireHrAdmin(await getActor(req));
  const { filename, csvText } = req.body;
  assertCsvFilename(filename);
  const { headers, rows } = parseCsv(String(csvText || ""));
  for (const col of ["empCode", "date"]) if (!headers.includes(col)) throw new Error(`Missing required CSV column: ${col}`);

  const deptMap = await getDeptRulesMap();
  const holidays = new Set((await prisma.holiday.findMany()).map((h) => h.date));
  let imported = 0;
  const errors: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNum = i + 2;
    const empCode = r.empCode?.trim();
    const date = r.date?.trim();
    if (!empCode || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
      errors.push(`Row ${rowNum}: invalid empCode or YYYY-MM-DD date.`);
      continue;
    }
    if (await isLocked(date)) {
      errors.push(`Row ${rowNum}: month for ${date} is locked by HR.`);
      continue;
    }
    const emp = await prisma.employee.findUnique({ where: { empCode } });
    if (!emp) {
      errors.push(`Row ${rowNum}: employee ${empCode} not found.`);
      continue;
    }
    const rule = deptMap[emp.department] || { workSchedule: "MON_FRI", lunchBreakMins: 30 };
    const off = L.isWeeklyOff(rule.workSchedule, date);
    const hol = holidays.has(date);
    const hasPunches = !!(r.punchIn && r.punchOut);
    const net = hasPunches ? L.netHours(r.punchIn, r.punchOut, rule.lunchBreakMins) : 0;
    const dayStatus = r.dayStatus?.trim().toUpperCase() || (hol ? "HOLIDAY" : off ? "WEEKLY_OFF" : "PRESENT");
    const data = {
      punchIn: hasPunches ? r.punchIn : null,
      punchOut: hasPunches ? r.punchOut : null,
      netWorkingHours: net,
      dayStatus,
      lunchDeductionMins: rule.lunchBreakMins,
    };
    await prisma.attendanceLog.upsert({
      where: { employeeId_date: { employeeId: emp.id, date } },
      update: data,
      create: { employeeId: emp.id, date, ...data },
    });
    await prisma.leaveRequest.deleteMany({ where: { employeeId: emp.id, type: "COMP_EARN", fromDate: date, status: "PENDING" } });
    const credit = hasPunches && (off || hol) ? L.compCredit(net) : 0;
    if (credit > 0) {
      await prisma.leaveRequest.create({
        data: { employeeId: emp.id, type: "COMP_EARN", fromDate: date, toDate: date, days: credit, reason: `CSV punch: ${net} net hrs on ${hol ? "holiday" : "weekly off"}` },
      });
    }
    imported++;
  }
  emitEvent("attendance");
  emitEvent("leaves");
  emitEvent("payroll");
  res.json({ imported, errors });
}));

const port = +(process.env.PORT || 3001);
app.listen(port, () => console.log(`API running on http://localhost:${port}`));
