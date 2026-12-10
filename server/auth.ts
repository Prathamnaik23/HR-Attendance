import crypto from "node:crypto";

export type UserRole = "EMPLOYEE" | "DEPT_HEAD" | "HR_HEAD";

export interface AuthUser {
  id: string;
  empCode: string;
  name: string;
  email: string;
  role: UserRole;
  department: string;
}

const AUTH_SECRET = process.env.AUTH_SECRET || "hr-payroll-session-secret-key-2026";

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

export function signToken(user: AuthUser, ttlSeconds = 60 * 60 * 24 * 7): string {
  const payload = b64url(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyToken(token: string): AuthUser | null {
  try {
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return null;
    const expectedSig = crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data?.id || !data?.role || (data.exp && data.exp < Math.floor(Date.now() / 1000))) return null;
    return {
      id: data.id,
      empCode: data.empCode,
      name: data.name,
      email: data.email,
      role: data.role,
      department: data.department,
    };
  } catch {
    return null;
  }
}
