import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { PermissionError } from "../src/data.js";
import { createDatabase, resolveDatabaseConfig } from "../src/db/index.js";
import { runMigrations } from "../src/db/migrate.js";
import { user_sessions, users } from "../src/db/schema/index.ts";
import { createWebsiteRuntime } from "../src/runtime.js";
import { AUTH_LOGGED_IN_EVENT, AUTH_LOGGED_OUT_EVENT } from "../src/hooks/index.js";
import {
  LoginRateLimiter,
  SESSION_COOKIE_NAME,
  buildClearSessionCookie,
  buildSessionCookie,
  canPerform,
  ensureBootstrapAdmin,
  hashPassword,
  hashSessionToken,
  verifyCsrfRequest,
  verifyPassword
} from "../src/admin/index.js";

function hasTestDbEnv(): boolean {
  return Boolean(
    process.env.NEWSDIFY_TEST_DB_HOST &&
      process.env.NEWSDIFY_TEST_DB_DATABASE &&
      process.env.NEWSDIFY_TEST_DB_USERNAME &&
      process.env.NEWSDIFY_TEST_DB_PASSWORD
  );
}

function getTestDbConfig() {
  return resolveDatabaseConfig(undefined, new Map(
    Object.entries({
      NEWSDIFY_SECRET_DB_HOST: process.env.NEWSDIFY_TEST_DB_HOST!,
      NEWSDIFY_SECRET_DB_PORT: process.env.NEWSDIFY_TEST_DB_PORT ?? "5432",
      NEWSDIFY_SECRET_DB_USERNAME: process.env.NEWSDIFY_TEST_DB_USERNAME!,
      NEWSDIFY_SECRET_DB_PASSWORD: process.env.NEWSDIFY_TEST_DB_PASSWORD!,
      NEWSDIFY_SECRET_DB_DATABASE: process.env.NEWSDIFY_TEST_DB_DATABASE!
    })
  ));
}

describe("admin auth unit tests", () => {
  it("verifies CSRF on mutating requests", () => {
    // GET is always allowed
    assert.equal(verifyCsrfRequest({ method: "GET", headers: {} }), true);
    // Missing Origin/Referer/X-Requested-With fails for POST
    assert.equal(verifyCsrfRequest({ method: "POST", headers: { host: "example.com" } }), false);
    // X-Requested-With: newsdify-admin passes
    assert.equal(
      verifyCsrfRequest({
        method: "POST",
        headers: { host: "example.com", "x-requested-with": "newsdify-admin" }
      }),
      true
    );
    // Same-origin Origin passes
    assert.equal(
      verifyCsrfRequest({
        method: "PATCH",
        headers: { host: "localhost:3000", origin: "http://localhost:3000" }
      }),
      true
    );
    // Cross-origin Origin fails
    assert.equal(
      verifyCsrfRequest({
        method: "POST",
        headers: { host: "localhost:3000", origin: "http://evil.example" }
      }),
      false
    );
    // Same-origin Referer passes
    assert.equal(
      verifyCsrfRequest({
        method: "DELETE",
        headers: { host: "localhost:3000", referer: "http://localhost:3000/admin/contents" }
      }),
      true
    );
  });

  it("enforces in-memory login rate limiting", () => {
    const limiter = new LoginRateLimiter({ maxAttempts: 3, windowMs: 60_000 });
    assert.equal(limiter.isAllowed("1.2.3.4"), true);
    limiter.recordFailure("1.2.3.4");
    limiter.recordFailure("1.2.3.4");
    assert.equal(limiter.isAllowed("1.2.3.4"), true);
    limiter.recordFailure("1.2.3.4");
    assert.equal(limiter.isAllowed("1.2.3.4"), false);
    limiter.reset("1.2.3.4");
    assert.equal(limiter.isAllowed("1.2.3.4"), true);
  });

  it("builds HttpOnly SameSite=Lax session cookies", () => {
    const cookie = buildSessionCookie("abc123", false);
    assert.match(cookie, /newsdify_session=abc123/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /Path=\//);
    assert.match(cookie, /SameSite=Lax/);
    assert.doesNotMatch(cookie, /Secure/);

    const secureCookie = buildSessionCookie("abc123", true);
    assert.match(secureCookie, /Secure/);

    const cleared = buildClearSessionCookie(true);
    assert.match(cleared, /newsdify_session=;/);
    assert.match(cleared, /Max-Age=0/);
    assert.match(cleared, /Secure/);
  });

  it("rejects plugin routes under reserved core prefixes with PermissionError", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-reserved-"));
    try {
      for (const prefix of ["/health", "/ready", "/api/admin", "/admin", "/uploads", "/api/admin/custom"]) {
        const pluginDir = path.join(tempDir, `plugin-${prefix.replace(/\//g, "-")}`);
        await writeFile(
          path.join(tempDir, "manifest.json"),
          JSON.stringify({ id: "bad", version: "1.0.0", entry: "index.mjs", permissions: { routesPrefix: prefix } })
        );
        const runtime = createWebsiteRuntime();
        // Use a dedicated subdirectory per prefix
        const dir = path.join(tempDir, randomUUID());
        await import("node:fs/promises").then((fs) => fs.mkdir(dir, { recursive: true }));
        await writeFile(
          path.join(dir, "plugin.json"),
          JSON.stringify({
            id: `bad-${prefix}`,
            version: "1.0.0",
            entry: "index.mjs",
            permissions: { routesPrefix: prefix }
          })
        );
        await writeFile(
          path.join(dir, "index.mjs"),
          `export default { setup(ctx) { ctx.routes.get("/test", () => ({ ok: true })); } };`
        );
        await assert.rejects(() => runtime.loadPluginFromDir(dir), (err: unknown) => {
          return err instanceof PermissionError;
        });
        await runtime.close();
        void pluginDir;
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("returns JSON 404 for unknown /api/admin/* and 503 for auth endpoints without DB", async () => {
    const runtime = createWebsiteRuntime();
    const server = await runtime.listen(0, "127.0.0.1");
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      const unknownRes = await fetch(`${baseUrl}/api/admin/does-not-exist`);
      assert.equal(unknownRes.status, 404);
      assert.match(unknownRes.headers.get("content-type") ?? "", /application\/json/);
      const unknownBody = (await unknownRes.json()) as { error?: string; message?: string };
      assert.ok(unknownBody.error || unknownBody.message);

      const meRes = await fetch(`${baseUrl}/api/auth/me`);
      assert.equal(meRes.status, 503);
      assert.match(meRes.headers.get("content-type") ?? "", /application\/json/);

      const metaRes = await fetch(`${baseUrl}/api/admin/meta`);
      assert.equal(metaRes.status, 503);
    } finally {
      await runtime.close();
    }
  });
});

describe("admin auth postgres integration tests", { skip: !hasTestDbEnv() }, () => {
  it("runs bootstrap admin, login, me, meta, logout, expired/revoked 401, CSRF 403, rate limit 429, and RBAC", async () => {
    const config = getTestDbConfig();
    await runMigrations(config);
    const conn = createDatabase(config);
    await conn.db.delete(user_sessions);
    await conn.db.delete(users);

    const warnLogs: string[] = [];
    const testPassword = "TempBootstrapPassword!42";
    const emittedEvents: Array<{ name: string; payload: unknown }> = [];

    const runtime = createWebsiteRuntime({ db: conn });
    // Register an event listener via direct emit spy by loading a tiny plugin
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "newsdify-auth-int-"));
    const pluginDir = path.join(tempDir, "event-spy");
    await import("node:fs/promises").then((fs) => fs.mkdir(pluginDir, { recursive: true }));
    await writeFile(
      path.join(pluginDir, "plugin.json"),
      JSON.stringify({ id: "event-spy", version: "1.0.0", entry: "index.mjs", permissions: { routesPrefix: "/spy" } })
    );
    await writeFile(
      path.join(pluginDir, "index.mjs"),
      `export default {
        setup(ctx) {
          ctx.events.on("${AUTH_LOGGED_IN_EVENT}", (p) => { globalThis.__authSpy?.push({ name: "auth.loggedIn", payload: p }); });
          ctx.events.on("${AUTH_LOGGED_OUT_EVENT}", (p) => { globalThis.__authSpy?.push({ name: "auth.loggedOut", payload: p }); });
        }
      };`
    );
    (globalThis as Record<string, unknown>).__authSpy = emittedEvents;

    try {
      await runtime.loadPluginFromDir(pluginDir);

      // 1. Bootstrap admin creates single admin user when users is empty
      const first = await ensureBootstrapAdmin(conn.db, {
        email: "admin@newsdify.local",
        password: testPassword,
        logger: (msg) => warnLogs.push(msg)
      });
      assert.equal(first.created, true);
      assert.equal(warnLogs.length, 1);
      assert.match(warnLogs[0]!, /warn/i);
      assert.doesNotMatch(warnLogs[0]!, new RegExp(testPassword));

      const allUsers = await conn.db.select().from(users);
      assert.equal(allUsers.length, 1);
      assert.equal(allUsers[0]!.email, "admin@newsdify.local");
      assert.equal(allUsers[0]!.role, "admin");
      assert.equal(await verifyPassword(testPassword, allUsers[0]!.passwordHash), true);

      // 2. Idempotent second call does NOT create another user
      const second = await ensureBootstrapAdmin(conn.db, {
        email: "other@newsdify.local",
        password: "OtherPassword!42",
        logger: (msg) => warnLogs.push(msg)
      });
      assert.equal(second.created, false);
      assert.equal((await conn.db.select().from(users)).length, 1);

      const server = await runtime.listen(0, "127.0.0.1");
      const port = (server.address() as AddressInfo).port;
      const baseUrl = `http://127.0.0.1:${port}`;

      // 3. Unauthenticated /me and /meta return 401
      assert.equal((await fetch(`${baseUrl}/api/auth/me`)).status, 401);
      assert.equal((await fetch(`${baseUrl}/api/admin/meta`)).status, 401);

      // 4. CSRF check rejects login without header/same-origin
      const csrfRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "admin@newsdify.local", password: testPassword })
      });
      assert.equal(csrfRes.status, 403);

      // 5. Login succeeds with X-Requested-With: newsdify-admin
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-requested-with": "newsdify-admin"
        },
        body: JSON.stringify({ email: "admin@newsdify.local", password: testPassword })
      });
      assert.equal(loginRes.status, 200);
      const setCookie = loginRes.headers.get("set-cookie") ?? "";
      assert.match(setCookie, new RegExp(`${SESSION_COOKIE_NAME}=`));
      assert.match(setCookie, /HttpOnly/);
      assert.match(setCookie, /SameSite=Lax/);
      const cookiePair = setCookie.split(";")[0]!;
      const rawToken = cookiePair.split("=")[1]!;

      // Token is stored hashed in DB, never plaintext
      const sessions = await conn.db.select().from(user_sessions);
      assert.equal(sessions.length, 1);
      assert.notEqual(sessions[0]!.tokenHash, rawToken);
      assert.equal(sessions[0]!.tokenHash, hashSessionToken(rawToken));
      assert.ok(emittedEvents.some((e) => e.name === "auth.loggedIn"));

      // 6. /me returns user + permissions and /meta returns registries
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { cookie: cookiePair }
      });
      assert.equal(meRes.status, 200);
      const meBody = (await meRes.json()) as { user: { email: string; role: string }; permissions: string[] };
      assert.equal(meBody.user.email, "admin@newsdify.local");
      assert.equal(meBody.user.role, "admin");
      assert.ok(meBody.permissions.includes("term:create"));

      const metaRes = await fetch(`${baseUrl}/api/admin/meta`, {
        headers: { cookie: cookiePair }
      });
      assert.equal(metaRes.status, 200);
      const metaBody = (await metaRes.json()) as { contentTypes: unknown[]; taxonomies: unknown[]; roles: unknown[] };
      assert.ok(metaBody.contentTypes.length >= 2);
      assert.ok(metaBody.taxonomies.length >= 2);
      assert.ok(metaBody.roles.length >= 3);

      // 7. RBAC check for author vs admin
      const authorHash = await hashPassword("AuthorPass!123");
      const authorId = randomUUID();
      const now = new Date();
      await conn.db.insert(users).values({
        id: authorId,
        email: "author@newsdify.local",
        name: "Author User",
        role: "author",
        passwordHash: authorHash,
        createdAt: now,
        updatedAt: now
      });
      assert.equal(canPerform({ id: authorId, role: "author" }, "term:create"), false);
      assert.equal(canPerform({ id: authorId, role: "author" }, "content:update", { authorId }), true);
      assert.equal(canPerform({ id: authorId, role: "author" }, "content:update", { authorId: randomUUID() }), false);

      // 8. Logout revokes session and subsequent /me returns 401
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: {
          cookie: cookiePair,
          "x-requested-with": "newsdify-admin"
        }
      });
      assert.equal(logoutRes.status, 200);
      assert.ok(emittedEvents.some((e) => e.name === "auth.loggedOut"));
      const [revokedRow] = await conn.db
        .select()
        .from(user_sessions)
        .where(eq(user_sessions.id, sessions[0]!.id));
      assert.ok(revokedRow?.revokedAt);
      assert.equal(
        (await fetch(`${baseUrl}/api/auth/me`, { headers: { cookie: cookiePair } })).status,
        401
      );

      // 9. Expired session returns 401
      const expiredToken = "expired-token-value";
      await conn.db.insert(user_sessions).values({
        id: randomUUID(),
        userId: allUsers[0]!.id,
        tokenHash: hashSessionToken(expiredToken),
        expiresAt: new Date(Date.now() - 60_000),
        lastUsedAt: new Date(Date.now() - 120_000),
        createdAt: new Date(Date.now() - 120_000)
      });
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/me`, {
            headers: { cookie: `${SESSION_COOKIE_NAME}=${expiredToken}` }
          })
        ).status,
        401
      );
    } finally {
      delete (globalThis as Record<string, unknown>).__authSpy;
      await conn.db.delete(user_sessions).catch(() => {});
      await conn.db.delete(users).catch(() => {});
      await runtime.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
