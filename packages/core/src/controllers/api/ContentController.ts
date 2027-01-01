import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Delete, Get, Patch, Post, Put } from "@tsed/schema";
import type { Request, Response } from "express";
import type { NewsdifyDatabase } from "../../db/client.js";
import type { ContentStatusAuthorizationGuard } from "../../interfaces/module.js";
import {
  ContentService,
  ContentServiceError,
  requireAdminAuth,
  requirePermission,
  verifyCsrfRequest,
  type ContentMediaInput,
  type ContentTermInput,
  type CreateContentInput,
  type UpdateContentInput
} from "../../admin/index.js";

export interface ContentControllerDeps {
  db?: NewsdifyDatabase;
  applyFilters?: <T>(hook: string, value: T) => Promise<T>;
  emitEvent?: (hook: string, payload: unknown) => Promise<void>;
  authorizeStatusChange?: ContentStatusAuthorizationGuard;
}

@Controller("/api/admin/contents")
export class ContentController {
  private deps: ContentControllerDeps = {};

  setDependencies(deps: ContentControllerDeps): void {
    this.deps = deps;
  }

  private createService(db: NewsdifyDatabase): ContentService {
    return new ContentService(db).setHooks({
      applyFilters: this.deps.applyFilters,
      emitEvent: this.deps.emitEvent,
      authorizeStatusChange: this.deps.authorizeStatusChange
    });
  }

  private handleError(error: unknown, res: Response): void {
    if (error instanceof ContentServiceError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: "Internal server error" });
  }

  @Get("/")
  async listContents(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "content:read", undefined, res)) {
      return;
    }

    const type = typeof req.query.type === "string" ? req.query.type : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const termId = typeof req.query.termId === "string" ? req.query.termId : undefined;
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const page = typeof req.query.page === "string" ? req.query.page : undefined;
    const perPage = typeof req.query.perPage === "string" ? req.query.perPage : undefined;

    try {
      const service = this.createService(this.deps.db!);
      const result = await service.listContents({ type, status, termId, q, page, perPage });
      res.status(200).json(result);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Get("/:id")
  async getContent(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "content:read", undefined, res)) {
      return;
    }

    const id = String(req.params.id ?? "");

    try {
      const service = this.createService(this.deps.db!);
      const record = await service.getContentById(id);
      res.status(200).json(record);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Post("/")
  async createContent(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "content:create", undefined, res)) {
      return;
    }

    const body = (req.body ?? {}) as CreateContentInput;

    if (
      body.authorId !== undefined &&
      body.authorId !== null &&
      body.authorId !== "" &&
      body.authorId !== session.user.id &&
      session.user.role !== "admin" &&
      session.user.role !== "editor"
    ) {
      res.status(403).json({
        error: "Only admin or editor users may assign a different author",
        code: "FORBIDDEN"
      });
      return;
    }

    try {
      const service = this.createService(this.deps.db!);
      const created = await service.createContent(body, session.user.id, session.user.role);
      res.status(201).json(created);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Patch("/:id")
  async updateContent(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session) {
      return;
    }

    const id = String(req.params.id ?? "");
    const body = (req.body ?? {}) as UpdateContentInput;

    try {
      const service = this.createService(this.deps.db!);
      const existing = await service.getContentRowById(id);
      if (!requirePermission(session.user, "content:update", { authorId: existing.authorId }, res)) {
        return;
      }
      if (
        body.authorId !== undefined &&
        body.authorId !== session.user.id &&
        body.authorId !== existing.authorId &&
        session.user.role !== "admin" &&
        session.user.role !== "editor"
      ) {
        res.status(403).json({
          error: "Only admin or editor users may reassign author",
          code: "FORBIDDEN"
        });
        return;
      }
      const updated = await service.updateContent(id, body, session.user.id, session.user.role);
      res.status(200).json(updated);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Put("/:id/terms")
  async replaceTerms(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session) {
      return;
    }

    const id = String(req.params.id ?? "");
    const body = (req.body ?? {}) as { terms?: ContentTermInput[] };
    const terms = Array.isArray(body.terms) ? body.terms : [];

    try {
      const service = this.createService(this.deps.db!);
      const existing = await service.getContentRowById(id);
      if (
        !requirePermission(session.user, "content:link-terms", { authorId: existing.authorId }, res)
      ) {
        return;
      }
      const updated = await service.replaceTerms(id, terms, session.user.id);
      res.status(200).json(updated);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Put("/:id/media")
  async replaceMedia(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session) {
      return;
    }

    const id = String(req.params.id ?? "");
    const body = (req.body ?? {}) as { media?: ContentMediaInput[] };
    const media = Array.isArray(body.media) ? body.media : [];

    try {
      const service = this.createService(this.deps.db!);
      const existing = await service.getContentRowById(id);
      if (
        !requirePermission(session.user, "content:link-media", { authorId: existing.authorId }, res)
      ) {
        return;
      }
      const updated = await service.replaceMedia(id, media, session.user.id);
      res.status(200).json(updated);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Delete("/:id")
  async deleteContent(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session) {
      return;
    }

    const id = String(req.params.id ?? "");

    try {
      const service = this.createService(this.deps.db!);
      const existing = await service.getContentRowById(id);
      if (!requirePermission(session.user, "content:delete", { authorId: existing.authorId }, res)) {
        return;
      }
      await service.deleteContent(id, session.user.id);
      res.status(200).json({ ok: true });
    } catch (error) {
      this.handleError(error, res);
    }
  }
}
