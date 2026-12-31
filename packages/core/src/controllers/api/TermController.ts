import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Delete, Get, Patch, Post } from "@tsed/schema";
import type { Request, Response } from "express";
import type { NewsdifyDatabase } from "../../db/client.js";
import {
  requireAdminAuth,
  requirePermission,
  TermService,
  TermServiceError,
  verifyCsrfRequest,
  type CreateTermInput,
  type UpdateTermInput
} from "../../admin/index.js";

export interface TermControllerDeps {
  db?: NewsdifyDatabase;
  applyFilters?: <T>(hook: string, value: T) => Promise<T>;
  emitEvent?: (hook: string, payload: unknown) => Promise<void>;
}

@Controller("/api/admin/terms")
export class TermController {
  private deps: TermControllerDeps = {};

  setDependencies(deps: TermControllerDeps): void {
    this.deps = deps;
  }

  private createService(db: NewsdifyDatabase): TermService {
    return new TermService(db, undefined, undefined, {
      applyFilters: this.deps.applyFilters,
      emitEvent: this.deps.emitEvent
    });
  }

  private handleError(error: unknown, res: Response): void {
    if (error instanceof TermServiceError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: "Internal server error" });
  }

  @Get("/")
  async listTerms(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "term:read", undefined, res)) {
      return;
    }

    const taxonomy = typeof req.query.taxonomy === "string" ? req.query.taxonomy : undefined;
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const page = typeof req.query.page === "string" ? req.query.page : undefined;
    const perPage = typeof req.query.perPage === "string" ? req.query.perPage : undefined;

    try {
      const service = this.createService(this.deps.db!);
      const result = await service.listTerms({ taxonomy, q, page, perPage });
      res.status(200).json(result);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Get("/:id")
  async getTerm(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "term:read", undefined, res)) {
      return;
    }

    const id = String(req.params.id ?? "");

    try {
      const service = this.createService(this.deps.db!);
      const term = await service.getTermById(id);
      res.status(200).json(term);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Post("/")
  async createTerm(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "term:create", undefined, res)) {
      return;
    }

    const body = (req.body ?? {}) as CreateTermInput;

    try {
      const service = this.createService(this.deps.db!);
      const created = await service.createTerm(body, session.user.id);
      res.status(201).json(created);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Patch("/:id")
  async updateTerm(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "term:update", undefined, res)) {
      return;
    }

    const id = String(req.params.id ?? "");
    const body = (req.body ?? {}) as UpdateTermInput;

    try {
      const service = this.createService(this.deps.db!);
      const updated = await service.updateTerm(id, body, session.user.id);
      res.status(200).json(updated);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Delete("/:id")
  async deleteTerm(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "term:delete", undefined, res)) {
      return;
    }

    const id = String(req.params.id ?? "");

    try {
      const service = this.createService(this.deps.db!);
      await service.deleteTerm(id, session.user.id);
      res.status(200).json({ ok: true });
    } catch (error) {
      this.handleError(error, res);
    }
  }
}
