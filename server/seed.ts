import { PrismaClient } from "@prisma/client";
import * as L from "./lib";
const prisma = new PrismaClient();

const people: [string, string, string, number][] = [
  ["Aarav Shah", "TECH", "Tech Head", 60000],
  ["Diya Patel", "TECH", "Frontend Developer", 55000],
  ["Kabir Mehta", "TECH", "Backend Developer", 65000],
  ["Isha Desai", "OPERATIONS", "Operations Executive", 40000],
  ["Rohan Joshi", "OPERATIONS", "Operations Head", 48000],
  ["Neha Trivedi", "OPERATIONS", "Support Executive", 36000],
  ["Vikram Singh", "SALES", "Sales Head", 70000],
  ["Priya Nair", "SALES", "Sales Executive", 42000],
  ["Manav Gupta", "SALES", "Sales Executive", 38000],
  ["Ananya Rao", "DESIGN", "Design Head", 62000],
  ["Siddharth Verma", "DESIGN", "Product Designer", 52000],
  ["Meera Kulkarni", "DESIGN", "UI/UX Designer", 46000],
];

const hhmm = (mins: number) => `${L.pad(Math.floor(mins / 60))}:${L.pad(mins % 60)}`;

async function main() {
  await prisma.payroll.deleteMany();
  await prisma.payrollLock.deleteMany();
  await prisma.leaveRequest.deleteMany();
  await prisma.weeklySummary.deleteMany();
  await prisma.attendanceLog.deleteMany();
  await prisma.customLeaveBalance.deleteMany();
  await prisma.leaveBalance.deleteMany();
  await prisma.holiday.deleteMany();
  await prisma.employee.deleteMany();
  await prisma.department.deleteMany();
  await prisma.shiftRule.deleteMany();
  await prisma.leaveTypeConfig.deleteMany();
  await prisma.customField.deleteMany();
  await prisma.attendanceStatusConfig.deleteMany();

  const stdShift = await prisma.shiftRule.create({
    data: {
      name: "Standard 10h Shift (30m Lunch, 48h/wk)",
      shiftStart: "09:30",
      shiftEnd: "19:30",
      dailyShiftHours: 10,
      lunchBreakMins: 30,
      weeklyTargetHours: 48,
      isDefault: true,
    },
  });

  const deptConfigs = [
    { code: "TECH", name: "Tech Team", workSchedule: "MON_FRI", shiftRuleId: stdShift.id },
    { code: "OPERATIONS", name: "Operations Team", workSchedule: "MON_FRI", shiftRuleId: stdShift.id },
    { code: "SALES", name: "Sales Team", workSchedule: "MON_SAT", shiftRuleId: stdShift.id },
    { code: "DESIGN", name: "Design Team", workSchedule: "MON_FRI", shiftRuleId: stdShift.id },
  ];
  for (const d of deptConfigs) await prisma.department.create({ data: d });

  const leaveTypes = [
    { code: "SL", name: "Sick Leave", annualQuota: 7, isPaid: true, isSystem: true },
    { code: "CL", name: "Casual Leave", annualQuota: 7, isPaid: true, isSystem: true },
    { code: "PL", name: "Paid Leave", annualQuota: 18, isPaid: true, isSystem: true },
    { code: "COMP_OFF", name: "Comp Off", annualQuota: 0, isPaid: true, isSystem: true },
  ];
  for (const lt of leaveTypes) await prisma.leaveTypeConfig.create({ data: lt });

  const statuses = [
    { code: "PRESENT", label: "Present", countsAsPaid: true, color: "green", isSystem: true },
    { code: "WEEKLY_OFF", label: "Weekly Off", countsAsPaid: true, color: "slate", isSystem: true },
    { code: "HOLIDAY", label: "Holiday", countsAsPaid: true, color: "blue", isSystem: true },
    { code: "SL", label: "Sick Leave", countsAsPaid: true, color: "amber", isSystem: true },
    { code: "CL", label: "Casual Leave", countsAsPaid: true, color: "amber", isSystem: true },
    { code: "PL", label: "Paid Leave", countsAsPaid: true, color: "amber", isSystem: true },
    { code: "COMP_OFF", label: "Comp Off", countsAsPaid: true, color: "indigo", isSystem: true },
    { code: "LOP", label: "Loss of Pay", countsAsPaid: false, color: "red", isSystem: true },
    { code: "WFH", label: "Work From Home", countsAsPaid: true, color: "teal", isSystem: false },
  ];
  for (const st of statuses) await prisma.attendanceStatusConfig.create({ data: st });

  await prisma.customField.create({
    data: {
      entity: "EMPLOYEE",
      key: "workMode",
      label: "Work Mode",
      fieldType: "SELECT",
      optionsJson: JSON.stringify(["On-Site", "Hybrid", "Remote"]),
    },
  });

  await prisma.holiday.create({ data: { date: "2026-12-25", name: "Christmas" } });
  const year = new Date().getFullYear();
  const todayStr = L.today();

  const empByCode: Record<string, number> = {};
  for (let i = 0; i < people.length; i++) {
    const [fullName, department, designation, gross] = people[i];
    const basic = Math.round(gross * 0.5);
    const hra = Math.round(gross * 0.2);
    const empCode = `EMP${String(i + 1).padStart(3, "0")}`;
    const emp = await prisma.employee.create({
      data: {
        empCode,
        fullName,
        department,
        designation,
        monthlyGrossSalary: gross,
        basicSalary: basic,
        hra,
        allowances: gross - basic - hra,
        joiningDate: "2024-04-01",
        customFieldsJson: JSON.stringify({ workMode: department === "DESIGN" ? "Hybrid" : "On-Site" }),
      },
    });
    empByCode[empCode] = emp.id;
    await prisma.leaveBalance.create({ data: { employeeId: emp.id, year } });

    // 5 weeks of demo punches. Every 3rd employee is a "short hours" employee -> triggers red warning.
    const short = i % 3 === 2;
    const schedule = department === "SALES" ? "MON_SAT" : "MON_FRI";
    for (let k = 35; k >= 0; k--) {
      const date = L.addDays(todayStr, -k);
      if (L.isWeeklyOff(schedule, date)) continue;
      const var_ = short ? (department === "SALES" ? -2 : -1) : 0.25;
      const inMin = 9 * 60 + 30;
      const outMin = inMin + Math.round((10 + var_) * 60);
      await prisma.attendanceLog.create({
        data: { employeeId: emp.id, date, punchIn: hhmm(inMin), punchOut: hhmm(outMin), netWorkingHours: L.netHours(hhmm(inMin), hhmm(outMin)) },
      });
    }
  }

  // Assign Department Heads
  await prisma.department.update({ where: { code: "TECH" }, data: { headEmployeeId: empByCode["EMP001"] } });
  await prisma.department.update({ where: { code: "OPERATIONS" }, data: { headEmployeeId: empByCode["EMP005"] } });
  await prisma.department.update({ where: { code: "SALES" }, data: { headEmployeeId: empByCode["EMP007"] } });
  await prisma.department.update({ where: { code: "DESIGN" }, data: { headEmployeeId: empByCode["EMP010"] } });

  // Demo pending leave + comp-off requests across teams
  await prisma.leaveRequest.create({ data: { employeeId: empByCode["EMP002"], type: "CL", fromDate: L.addDays(todayStr, 5), toDate: L.addDays(todayStr, 5), days: 1, reason: "Family function" } });
  await prisma.leaveRequest.create({ data: { employeeId: empByCode["EMP004"], type: "SL", fromDate: L.addDays(todayStr, 8), toDate: L.addDays(todayStr, 9), days: 2, reason: "Fever" } });
  await prisma.leaveRequest.create({ data: { employeeId: empByCode["EMP011"], type: "PL", fromDate: L.addDays(todayStr, 6), toDate: L.addDays(todayStr, 7), days: 2, reason: "Design conference travel" } });
  await prisma.leaveRequest.create({ data: { employeeId: empByCode["EMP012"], type: "COMP_EARN", fromDate: L.addDays(todayStr, -3), toDate: L.addDays(todayStr, -3), days: 1, reason: "Worked 8.5 net hrs on weekly off (sprint release)" } });

  console.log("Seeded", people.length, "employees across 4 departments (including Design Team) with Department Heads.");
}
main().finally(() => prisma.$disconnect());
