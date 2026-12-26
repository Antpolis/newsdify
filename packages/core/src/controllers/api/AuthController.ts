import { randomUUID } from "node:crypto";
import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Get, Post } from "@tsed/schema";
import { eq } from "drizzle-orm";
import type { Request, Response } from "express";
import type { NewsdifyDatabase } from "../../db/client.js";
import { user_sessions, users } from "../../db/schema/index.ts";
import { AUTH_LOGGED_IN_EVENT, AUTH_LOGGED_OUT_EVENT } from "../../hooks/index.js";
import {
  LoginRateLimiter,
  SESSION_TTL_MS,
  authenticateRequest,
  buildClearSessionCookie,
  buildSessionCookie,
  generateSessionToken,
  getClientIp,
  getRolePermissions,
  hashSessionToken,
  isSecureRequest,
  verifyCsrfRequest,
  verifyPassword
} from "../../admin/index.js";

export interface AuthControllerDeps {
  db?: NewsdifyDatabase;
  emitEvent?: <T = unknown>(event: string, payload: T) => Promise<void>;
  rateLimiter?: LoginRateLimiter;
}

@Controller("/api/auth")
export class AuthController {
  private deps: AuthControllerDeps = {};
  private defaultRateLimiter = new LoginRateLimiter();

  setDependencies(deps: AuthControllerDeps): void {
    this.deps = deps;
  }

  private get rateLimiter(): LoginRateLimiter {
    return this.deps.rateLimiter ?? this.defaultRateLimiter;
  }

  @Post("/login")
  async login(@Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.deps.db;
    if (!db) {
      res.status(503).json({ error: "Database is not configured" });
      return;
    }

    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const clientIp = getClientIp(req);
    if (!this.rateLimiter.isAllowed(clientIp)) {
      res.status(429).json({ error: "Too many login attempts" });
      return;
    }

    const body = (req.body ?? {}) as { email?: unknown; password?: unknown };
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      this.rateLimiter.recordFailure(clientIp);
      res.status(400).json({ error: "Email and password are required" });
      return;
    }

    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    const user = rows[0];

    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      this.rateLimiter.recordFailure(clientIp);
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    this.rateLimiter.reset(clientIp);

    const rawToken = generateSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    await db.insert(user_sessions).values({
      id: randomUUID(),
      userId: user.id,
      tokenHash,
      ipAddress: clientIp === "unknown" ? null : clientIp,
      userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
      expiresAt,
      lastUsedAt: now,
      createdAt: now
    });

    res.setHeader("Set-Cookie", buildSessionCookie(rawToken, isSecureRequest(req)));

    if (this.deps.emitEvent) {
      await this.deps.emitEvent(AUTH_LOGGED_IN_EVENT, {
        userId: user.id,
        email: user.email,
        role: user.role,
        ipAddress: clientIp === "unknown" ? null : clientIp
      });
    }

    res.status(200).json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
    });
  }

  @Post("/logout")
  async logout(@Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.deps.db;
    if (!db) {
      res.status(503).json({ error: "Database is not configured" });
      return;
    }

    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await authenticateRequest(db, req);
    if (session) {
      await db
        .update(user_sessions)
        .set({ revokedAt: new Date() })
        .where(eq(user_sessions.id, session.sessionId));

      if (this.deps.emitEvent) {
        await this.deps.emitEvent(AUTH_LOGGED_OUT_EVENT, {
          userId: session.user.id,
          sessionId: session.sessionId
        });
      }
    }

    res.setHeader("Set-Cookie", buildClearSessionCookie(isSecureRequest(req)));
    res.status(200).json({ ok: true });
  }

  @Get("/me")
  async me(@Req() req: Request, @Res() res: Response): Promise<void> {
    const db = this.deps.db;
    if (!db) {
      res.status(503).json({ error: "Database is not configured" });
      return;
    }

    const session = await authenticateRequest(db, req);
    if (!session) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    res.status(200).json({
      user: session.user,
      permissions: getRolePermissions(session.user.role)
    });
  }
}
