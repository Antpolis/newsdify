import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Delete, Get, Patch, Post } from "@tsed/schema";
import type { Request, Response } from "express";
import { validate as validateUuid } from "uuid";
import type { NewsdifyDatabase } from "../../db/client.js";
import {
  requireAdminAuth,
  requirePermission,
  verifyCsrfRequest
} from "../../admin/index.js";
import type { UserFilterHook } from "../../hooks/filter/user-filter.hook.ts";
import {
  UserRepository,
  UserRepositoryError,
  type CreateUserInput,
  type UpdateUserInput
} from "../../repo/user.repo.ts";

export interface UserControllerDeps {
  db?: NewsdifyDatabase;
  userFilterHook?: UserFilterHook;
}

@Controller("/api/admin/users")
export class UserController {
  private deps: UserControllerDeps = {};

  setDependencies(deps: UserControllerDeps): void {
    this.deps = deps;
  }

  private createRepo(db: NewsdifyDatabase): UserRepository {
    return new UserRepository(db, this.deps.userFilterHook);
  }

  private handleError(error: unknown, res: Response): void {
    if (error instanceof UserRepositoryError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: "Internal server error" });
  }

  @Get("/")
  async listUsers(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "user:read", undefined, res)) {
      return;
    }

    const role = typeof req.query.role === "string" ? req.query.role : undefined;
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const page = typeof req.query.page === "string" ? req.query.page : undefined;
    const perPage = typeof req.query.perPage === "string" ? req.query.perPage : undefined;

    try {
      const repo = this.createRepo(this.deps.db!);
      const result = await repo.listUsers({ role, q, page, perPage });
      res.status(200).json(result);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Get("/:id")
  async getUser(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "user:read", undefined, res)) {
      return;
    }

    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid user id", code: "INVALID_ID" });
      return;
    }

    try {
      const repo = this.createRepo(this.deps.db!);
      const user = await repo.getById(id);
      if (!user) {
        res.status(404).json({ error: "User not found", code: "NOT_FOUND" });
        return;
      }
      res.status(200).json(user);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Post("/")
  async createUser(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "user:create", undefined, res)) {
      return;
    }

    const body = (req.body ?? {}) as Partial<CreateUserInput>;

    try {
      const repo = this.createRepo(this.deps.db!);
      const created = await repo.create(body);
      res.status(201).json(created);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Patch("/:id")
  async updateUser(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "user:update", undefined, res)) {
      return;
    }

    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid user id", code: "INVALID_ID" });
      return;
    }

    const body = (req.body ?? {}) as UpdateUserInput;

    try {
      const repo = this.createRepo(this.deps.db!);
      const updated = await repo.updateById(id, body, session.user.id);
      if (!updated) {
        res.status(404).json({ error: "User not found", code: "NOT_FOUND" });
        return;
      }
      res.status(200).json(updated);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Delete("/:id")
  async deleteUser(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "user:delete", undefined, res)) {
      return;
    }

    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid user id", code: "INVALID_ID" });
      return;
    }

    try {
      const repo = this.createRepo(this.deps.db!);
      const deleted = await repo.deleteById(id, session.user.id);
      if (!deleted) {
        res.status(404).json({ error: "User not found", code: "NOT_FOUND" });
        return;
      }
      res.status(200).json({ ok: true });
    } catch (error) {
      this.handleError(error, res);
    }
  }
}
