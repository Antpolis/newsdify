import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { v7 as uuidv7 } from "uuid";
import { canPerform, getRolePermissions } from "../src/admin/rbac.js";
import { UserFilterHook } from "../src/hooks/filter/user-filter.hook.js";
import { UserRepository, UserRepositoryError } from "../src/repo/user.repo.js";
import { users } from "../src/db/schema/users.js";
import { user_sessions } from "../src/db/schema/user_sessions.js";
import type { NewsdifyDatabase } from "../src/db/client.js";

interface StoredUser {
  id: string;
  email: string;
  name: string;
  role: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredSession {
  id: string;
  userId: string;
  revokedAt: Date | null;
}

function createFakeDb(initialUsers: StoredUser[] = [], initialSessions: StoredSession[] = []) {
  const userRows = [...initialUsers];
  const sessionRows = [...initialSessions];

  const makeApi = () => ({
    select: (cols?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        const project = (row: StoredUser) => {
          if (!cols) return { ...row };
          const out: Record<string, unknown> = {};
          for (const key of Object.keys(cols)) {
            out[key] = (row as unknown as Record<string, unknown>)[key];
          }
          return out;
        };

        const runWhere = (whereClause: unknown) => {
          const chunks = (whereClause as { queryChunks?: unknown[] })?.queryChunks ?? [];
          const params = chunks
            .filter((c): c is { value: unknown } => !!c && typeof c === "object" && "value" in c)
            .map((c) => c.value);
          const filtered =
            table === users
              ? userRows.filter((u) => {
                  if (params.includes(u.id)) return true;
                  if (params.includes(u.email)) return true;
                  if (params.includes("admin") && u.role === "admin") return true;
                  return false;
                })
              : [];
          return {
            limit: async (n: number) => filtered.slice(0, n).map(project),
            orderBy: async () => filtered.map(project),
            then: (resolve: (v: unknown) => void) => resolve(filtered.map(project))
          };
        };

        return {
          where: runWhere,
          orderBy: async () =>
            table === users
              ? [...userRows].sort((a, b) => a.email.localeCompare(b.email)).map(project)
              : []
        };
      }
    }),
    insert: (table: unknown) => ({
      values: (vals: StoredUser) => ({
        returning: async (cols?: Record<string, unknown>) => {
          if (table === users) {
            if (userRows.some((u) => u.email === vals.email)) {
              const err = new Error("duplicate key") as Error & { code: string };
              err.code = "23505";
              throw err;
            }
            userRows.push({ ...vals });
            const out: Record<string, unknown> = {};
            for (const key of Object.keys(cols ?? vals)) {
              out[key] = (vals as unknown as Record<string, unknown>)[key];
            }
            return [out];
          }
          return [];
        }
      })
    }),
    update: (table: unknown) => ({
      set: (patch: Partial<StoredUser> & Partial<StoredSession>) => ({
        where: (_whereClause: unknown) => {
          if (table === user_sessions) {
            for (const s of sessionRows) {
              if (s.revokedAt === null) {
                s.revokedAt = patch.revokedAt ?? new Date();
              }
            }
            return Promise.resolve();
          }
          const target = userRows[0];
          if (target) {
            Object.assign(target, patch);
          }
          return {
            returning: async (cols?: Record<string, unknown>) => {
              if (!target) return [];
              const out: Record<string, unknown> = {};
              for (const key of Object.keys(cols ?? target)) {
                out[key] = (target as unknown as Record<string, unknown>)[key];
              }
              return [out];
            }
          };
        }
      })
    }),
    delete: (table: unknown) => ({
      where: async () => {
        if (table === users) {
          userRows.shift();
        }
      }
    }),
    transaction: async <T>(fn: (tx: ReturnType<typeof makeApi>) => Promise<T>) => fn(makeApi())
  });

  return {
    db: makeApi() as unknown as NewsdifyDatabase,
    userRows,
    sessionRows
  };
}

describe("admin RBAC user permissions", () => {
  it("grants user:* permissions only to admin", () => {
    const adminPerms = getRolePermissions("admin");
    const editorPerms = getRolePermissions("editor");
    const authorPerms = getRolePermissions("author");

    for (const perm of ["user:read", "user:create", "user:update", "user:delete"] as const) {
      assert.equal(adminPerms.includes(perm), true);
      assert.equal(editorPerms.includes(perm), false);
      assert.equal(authorPerms.includes(perm), false);
      assert.equal(canPerform({ id: "u1", role: "admin" }, perm), true);
      assert.equal(canPerform({ id: "u2", role: "editor" }, perm), false);
      assert.equal(canPerform({ id: "u3", role: "author" }, perm), false);
    }
  });
});

describe("UserRepository", () => {
  it("validates role against UserFilterHook.getRoles()", async () => {
    const { db } = createFakeDb();
    const filterHook = new UserFilterHook();
    const repo = new UserRepository(db, filterHook);

    await assert.rejects(
      () =>
        repo.create({
          email: "new@example.com",
          name: "New User",
          role: "superadmin",
          password: "secret-password"
        }),
      (err: unknown) =>
        err instanceof UserRepositoryError &&
        err.status === 400 &&
        err.code === "INVALID_ROLE"
    );
  });

  it("prevents self-delete with 400 CANNOT_DELETE_SELF", async () => {
    const adminId = uuidv7();
    const { db } = createFakeDb([
      {
        id: adminId,
        email: "admin@example.com",
        name: "Admin",
        role: "admin",
        passwordHash: "scrypt$00$00",
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ]);
    const repo = new UserRepository(db);

    await assert.rejects(
      () => repo.deleteById(adminId, adminId),
      (err: unknown) =>
        err instanceof UserRepositoryError &&
        err.status === 400 &&
        err.code === "CANNOT_DELETE_SELF"
    );
  });

  it("prevents deleting the last admin with 409 LAST_ADMIN_REQUIRED", async () => {
    const adminId = uuidv7();
    const otherAdminId = uuidv7();
    const { db } = createFakeDb([
      {
        id: adminId,
        email: "admin@example.com",
        name: "Admin",
        role: "admin",
        passwordHash: "scrypt$00$00",
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ]);
    const repo = new UserRepository(db);

    await assert.rejects(
      () => repo.deleteById(adminId, otherAdminId),
      (err: unknown) =>
        err instanceof UserRepositoryError &&
        err.status === 409 &&
        err.code === "LAST_ADMIN_REQUIRED"
    );
  });

  it("prevents self-demotion with 400 CANNOT_DEMOTE_SELF", async () => {
    const adminId = uuidv7();
    const { db } = createFakeDb([
      {
        id: adminId,
        email: "admin@example.com",
        name: "Admin",
        role: "admin",
        passwordHash: "scrypt$00$00",
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ]);
    const repo = new UserRepository(db);

    await assert.rejects(
      () => repo.updateById(adminId, { role: "editor" }, adminId),
      (err: unknown) =>
        err instanceof UserRepositoryError &&
        err.status === 400 &&
        err.code === "CANNOT_DEMOTE_SELF"
    );
  });

  it("prevents demoting the last admin with 409 LAST_ADMIN_REQUIRED", async () => {
    const adminId = uuidv7();
    const otherAdminId = uuidv7();
    const { db } = createFakeDb([
      {
        id: adminId,
        email: "admin@example.com",
        name: "Admin",
        role: "admin",
        passwordHash: "scrypt$00$00",
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ]);
    const repo = new UserRepository(db);

    await assert.rejects(
      () => repo.updateById(adminId, { role: "editor" }, otherAdminId),
      (err: unknown) =>
        err instanceof UserRepositoryError &&
        err.status === 409 &&
        err.code === "LAST_ADMIN_REQUIRED"
    );
  });

  it("rejects duplicate email with 409 DUPLICATE_EMAIL", async () => {
    const existingId = uuidv7();
    const { db } = createFakeDb([
      {
        id: existingId,
        email: "taken@example.com",
        name: "Taken",
        role: "author",
        passwordHash: "scrypt$00$00",
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ]);
    const repo = new UserRepository(db);

    await assert.rejects(
      () =>
        repo.create({
          email: "  TAKEN@Example.com  ",
          name: "Dup",
          role: "author",
          password: "secret-password"
        }),
      (err: unknown) =>
        err instanceof UserRepositoryError &&
        err.status === 409 &&
        err.code === "DUPLICATE_EMAIL"
    );
  });
});
