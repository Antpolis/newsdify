import { Inject, Service } from "@tsed/di";
import { and, count, desc, eq, ilike, isNull, or } from "drizzle-orm";
import { v7 as uuidv7, validate as validateUuid } from "uuid";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { users } from "../db/schema/users.ts";
import { user_sessions } from "../db/schema/user_sessions.ts";
import type { UserDto } from "../dto/user.dto.ts";
import { DEFAULT_USER_ROLES, UserFilterHook } from "../hooks/filter/user-filter.hook.ts";
import { hashPassword } from "../ulti/password.ulti.ts";
import {
  buildPaginationMeta,
  parsePaginationQuery,
  type PaginatedResult
} from "../ulti/pagination.ulti.ts";
import { BaseRepository } from "./base.repo.ts";

export interface ListUsersQuery {
  role?: string;
  q?: string;
  page?: number | string;
  perPage?: number | string;
}

export interface CreateUserInput {
  email: string;
  name: string;
  role: string;
  password: string;
}

export interface UpdateUserInput {
  email?: string;
  name?: string;
  role?: string;
  password?: string;
}

export class UserRepositoryError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "UserRepositoryError";
    this.status = status;
    this.code = code;
  }
}

const USER_PUBLIC_COLUMNS = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt
};

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { code?: string; cause?: { code?: string } };
  return err.code === "23505" || err.cause?.code === "23505";
}

function roleRank(role: string): number {
  if (role === "admin") return 3;
  if (role === "editor") return 2;
  if (role === "author") return 1;
  return 0;
}

@Service()
export class UserRepository extends BaseRepository<UserDto> {
  constructor(
    @Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase,
    @Inject(UserFilterHook) private readonly userFilterHook?: UserFilterHook
  ) {
    super();
  }

  private async getAllowedRoles(): Promise<Set<string>> {
    const options = this.userFilterHook
      ? await this.userFilterHook.getRoles()
      : DEFAULT_USER_ROLES;
    return new Set(options.map((opt) => opt.name));
  }

  private async assertValidRole(role: string): Promise<void> {
    const allowed = await this.getAllowedRoles();
    if (!allowed.has(role)) {
      throw new UserRepositoryError(400, "INVALID_ROLE", `Invalid role: ${role}`);
    }
  }

  async listUsers(query?: ListUsersQuery): Promise<PaginatedResult<UserDto>> {
    const { page, perPage, offset } = parsePaginationQuery(query ?? {});
    const conditions = [];
    if (query?.role) {
      conditions.push(eq(users.role, query.role));
    }
    const search = query?.q?.trim();
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(or(ilike(users.email, pattern), ilike(users.name, pattern)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [{ value: totalRaw }] = await this.db
      .select({ value: count() })
      .from(users)
      .where(whereClause);
    const total = Number(totalRaw ?? 0);

    const items = await this.db
      .select(USER_PUBLIC_COLUMNS)
      .from(users)
      .where(whereClause)
      .orderBy(desc(users.updatedAt), desc(users.id))
      .limit(perPage)
      .offset(offset);

    return {
      items,
      pagination: buildPaginationMeta(page, perPage, total)
    };
  }

  override async getById(id: string): Promise<UserDto | null> {
    if (!validateUuid(id)) {
      return null;
    }
    const [row] = await this.db
      .select(USER_PUBLIC_COLUMNS)
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row ?? null;
  }

  async getByEmail(email: string): Promise<UserDto | null> {
    const normalized = normalizeEmail(email);
    const [row] = await this.db
      .select(USER_PUBLIC_COLUMNS)
      .from(users)
      .where(eq(users.email, normalized))
      .limit(1);
    return row ?? null;
  }

  override async create(input: Partial<UserDto> & Partial<CreateUserInput>): Promise<UserDto> {
    const rawEmail = typeof input.email === "string" ? input.email : "";
    const email = normalizeEmail(rawEmail);
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const role = typeof input.role === "string" ? input.role.trim() : "";
    const password = typeof input.password === "string" ? input.password : "";

    if (!email || !email.includes("@")) {
      throw new UserRepositoryError(400, "INVALID_EMAIL", "A valid email address is required");
    }
    if (!name) {
      throw new UserRepositoryError(400, "INVALID_NAME", "Name is required");
    }
    if (!password) {
      throw new UserRepositoryError(400, "INVALID_PASSWORD", "Password is required");
    }

    await this.assertValidRole(role);

    const existing = await this.getByEmail(email);
    if (existing) {
      throw new UserRepositoryError(409, "DUPLICATE_EMAIL", "A user with this email already exists");
    }

    const now = new Date();
    const passwordHash = await hashPassword(password);
    const id = uuidv7();

    try {
      const [created] = await this.db
        .insert(users)
        .values({
          id,
          email,
          name,
          role,
          passwordHash,
          createdAt: now,
          updatedAt: now
        })
        .returning(USER_PUBLIC_COLUMNS);

      if (!created) {
        throw new Error("Failed to create user");
      }
      return created;
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new UserRepositoryError(
          409,
          "DUPLICATE_EMAIL",
          "A user with this email already exists"
        );
      }
      throw error;
    }
  }

  override async updateById(
    id: string,
    input: Partial<UserDto> & UpdateUserInput,
    actorId?: string
  ): Promise<UserDto | null> {
    if (!validateUuid(id)) {
      return null;
    }

    if (input.role !== undefined) {
      await this.assertValidRole(input.role.trim());
    }

    const nextEmail =
      input.email !== undefined ? normalizeEmail(input.email) : undefined;
    if (nextEmail !== undefined && (!nextEmail || !nextEmail.includes("@"))) {
      throw new UserRepositoryError(400, "INVALID_EMAIL", "A valid email address is required");
    }

    const nextName = input.name !== undefined ? input.name.trim() : undefined;
    if (nextName !== undefined && !nextName) {
      throw new UserRepositoryError(400, "INVALID_NAME", "Name cannot be empty");
    }

    const passwordChanged = typeof input.password === "string" && input.password.length > 0;
    const nextPasswordHash = passwordChanged ? await hashPassword(input.password!) : undefined;
    const nextRole = input.role !== undefined ? input.role.trim() : undefined;

    try {
      return await this.db.transaction(async (tx) => {
        const [existing] = await tx
          .select(USER_PUBLIC_COLUMNS)
          .from(users)
          .where(eq(users.id, id))
          .limit(1);

        if (!existing) {
          return null;
        }

        if (nextEmail && nextEmail !== existing.email) {
          const [dup] = await tx
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, nextEmail))
            .limit(1);
          if (dup && dup.id !== id) {
            throw new UserRepositoryError(
              409,
              "DUPLICATE_EMAIL",
              "A user with this email already exists"
            );
          }
        }

        const isDemotingAdmin =
          existing.role === "admin" && nextRole !== undefined && nextRole !== "admin";

        if (isDemotingAdmin) {
          if (actorId && actorId === id) {
            throw new UserRepositoryError(
              400,
              "CANNOT_DEMOTE_SELF",
              "Cannot demote your own admin account"
            );
          }

          const admins = await tx
            .select({ id: users.id })
            .from(users)
            .where(eq(users.role, "admin"));
          if (admins.length <= 1) {
            throw new UserRepositoryError(
              409,
              "LAST_ADMIN_REQUIRED",
              "At least one admin user is required"
            );
          }
        }

        const roleDowngraded =
          nextRole !== undefined &&
          nextRole !== existing.role &&
          roleRank(nextRole) < roleRank(existing.role);

        const now = new Date();
        const patch: Partial<typeof users.$inferInsert> = {
          updatedAt: now
        };
        if (nextEmail !== undefined) patch.email = nextEmail;
        if (nextName !== undefined) patch.name = nextName;
        if (nextRole !== undefined) patch.role = nextRole;
        if (nextPasswordHash !== undefined) patch.passwordHash = nextPasswordHash;

        const [updated] = await tx
          .update(users)
          .set(patch)
          .where(eq(users.id, id))
          .returning(USER_PUBLIC_COLUMNS);

        if (passwordChanged || roleDowngraded) {
          await tx
            .update(user_sessions)
            .set({ revokedAt: now })
            .where(and(eq(user_sessions.userId, id), isNull(user_sessions.revokedAt)));
        }

        return updated ?? null;
      });
    } catch (error) {
      if (error instanceof UserRepositoryError) {
        throw error;
      }
      if (isPgUniqueViolation(error)) {
        throw new UserRepositoryError(
          409,
          "DUPLICATE_EMAIL",
          "A user with this email already exists"
        );
      }
      throw error;
    }
  }

  override async deleteById(id: string, actorId?: string): Promise<boolean> {
    if (!validateUuid(id)) {
      return false;
    }

    if (actorId && actorId === id) {
      throw new UserRepositoryError(
        400,
        "CANNOT_DELETE_SELF",
        "Cannot delete your own account"
      );
    }

    return await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select(USER_PUBLIC_COLUMNS)
        .from(users)
        .where(eq(users.id, id))
        .limit(1);

      if (!existing) {
        return false;
      }

      if (existing.role === "admin") {
        const admins = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.role, "admin"));
        if (admins.length <= 1) {
          throw new UserRepositoryError(
            409,
            "LAST_ADMIN_REQUIRED",
            "At least one admin user is required"
          );
        }
      }

      await tx.delete(users).where(eq(users.id, id));
      return true;
    });
  }
}
