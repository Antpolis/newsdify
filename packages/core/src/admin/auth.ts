import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Request, Response } from "express";
import type { NewsdifyDatabase } from "../db/client.js";
import { user_sessions, users } from "../db/schema.js";
import { hashPassword, hashSessionToken, parseCookies } from "./crypto.js";
import { canPerform, type AdminPermission, type ResourceOwnerContext } from "./rbac.js";

export const SESSION_COOKIE_NAME = "newsdify_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_BOOTSTRAP_EMAIL = "admin@newsdify.local";

export interface AuthenticatedAdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

export interface AuthenticatedSession {
  user: AuthenticatedAdminUser;
  sessionId: string;
}

export interface BootstrapAdminOptions {
  email?: string;
  password?: string;
  name?: string;
  logger?: (message: string) => void;
}

export async function ensureBootstrapAdmin(
  db: NewsdifyDatabase,
  options?: BootstrapAdminOptions
): Promise<{ created: boolean; email?: string }> {
  const existing = await db.select({ id: users.id }).from(users).limit(1);
  if (existing.length > 0) {
    return { created: false };
  }

  const email = (
    options?.email?.trim() ||
    process.env.NEWSDIFY_SECRET_ADMIN_EMAIL?.trim() ||
    DEFAULT_BOOTSTRAP_EMAIL
  ).toLowerCase();
  const password =
    options?.password ||
    process.env.NEWSDIFY_SECRET_ADMIN_PASSWORD ||
    randomBytes(24).toString("base64url");
  const name = options?.name?.trim() || "Administrator";

  const now = new Date();
  const passwordHash = await hashPassword(password);

  const inserted = await db
    .insert(users)
    .values({
      id: randomUUID(),
      email,
      name,
      role: "admin",
      passwordHash,
      createdAt: now,
      updatedAt: now
    })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id, email: users.email });

  if (inserted.length === 0) {
    return { created: false };
  }

  const warnMsg = JSON.stringify({
    level: "warn",
    msg: "Bootstrapped temporary MVP admin account — replace via Setup Wizard",
    email
  });
  (options?.logger ?? console.warn)(warnMsg);

  return { created: true, email };
}

export interface LoginRateLimiterOptions {
  maxAttempts?: number;
  windowMs?: number;
}

export class LoginRateLimiter {
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly attempts = new Map<string, number[]>();

  constructor(options?: LoginRateLimiterOptions) {
    this.maxAttempts = options?.maxAttempts ?? 10;
    this.windowMs = options?.windowMs ?? 15 * 60 * 1000;
  }

  private prune(key: string, now: number): number[] {
    const cutoff = now - this.windowMs;
    const recent = (this.attempts.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      this.attempts.delete(key);
    } else {
      this.attempts.set(key, recent);
    }
    return recent;
  }

  isAllowed(key: string): boolean {
    const recent = this.prune(key, Date.now());
    return recent.length < this.maxAttempts;
  }

  recordFailure(key: string): void {
    const now = Date.now();
    const recent = this.prune(key, now);
    recent.push(now);
    this.attempts.set(key, recent);
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}

export function isSecureRequest(req: Pick<Request, "secure" | "headers">): boolean {
  if (req.secure) {
    return true;
  }
  const forwardedProto = String(req.headers["x-forwarded-proto"] ?? "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  return forwardedProto === "https";
}

export function buildSessionCookie(token: string, isSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (isSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearSessionCookie(isSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    "Max-Age=0"
  ];
  if (isSecure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function verifyCsrfRequest(req: {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
}): boolean {
  const method = (req.method ?? "GET").toUpperCase();
  if (!MUTATING_METHODS.has(method)) {
    return true;
  }

  const xRequestedWith = String(req.headers["x-requested-with"] ?? "").trim();
  if (xRequestedWith === "newsdify-admin") {
    return true;
  }

  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  if (!host) {
    return false;
  }

  const origin = String(req.headers.origin ?? "").trim();
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }

  const referer = String(req.headers.referer ?? "").trim();
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }

  return false;
}

export function getClientIp(req: Request): string {
  const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim();
  return forwarded || req.ip || req.socket?.remoteAddress || "unknown";
}

export async function authenticateRequest(
  db: NewsdifyDatabase,
  req: Pick<Request, "headers">
): Promise<AuthenticatedSession | null> {
  const cookies = parseCookies(
    typeof req.headers.cookie === "string" ? req.headers.cookie : undefined
  );
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: user_sessions.id,
      userId: users.id,
      email: users.email,
      name: users.name,
      role: users.role
    })
    .from(user_sessions)
    .innerJoin(users, eq(user_sessions.userId, users.id))
    .where(
      and(
        eq(user_sessions.tokenHash, tokenHash),
        isNull(user_sessions.revokedAt),
        gt(user_sessions.expiresAt, now)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  await db
    .update(user_sessions)
    .set({ lastUsedAt: now })
    .where(eq(user_sessions.id, row.sessionId));

  return {
    sessionId: row.sessionId,
    user: {
      id: row.userId,
      email: row.email,
      name: row.name,
      role: row.role
    }
  };
}

export async function requireAdminAuth(
  db: NewsdifyDatabase | undefined,
  req: Request,
  res: Response
): Promise<AuthenticatedSession | null> {
  if (!db) {
    res.status(503).json({ error: "Database is not configured" });
    return null;
  }
  const session = await authenticateRequest(db, req);
  if (!session) {
    res.status(401).json({ error: "Authentication required" });
    return null;
  }
  return session;
}

export function requirePermission(
  user: AuthenticatedAdminUser,
  permission: AdminPermission,
  resource: ResourceOwnerContext | undefined,
  res: Response
): boolean {
  if (!canPerform(user, permission, resource)) {
    res.status(403).json({ error: "Forbidden" });
    return false;
  }
  return true;
}
