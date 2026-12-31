import multer from "multer";
import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Delete, Get, Patch, Post, Put } from "@tsed/schema";
import type { Request, Response } from "express";
import type { NewsdifyDatabase } from "../../db/client.js";
import {
  requireAdminAuth,
  requirePermission,
  verifyCsrfRequest
} from "../../admin/auth.js";
import { ConfigService } from "../../service/config.service.ts";
import {
  MAX_MEDIA_UPLOAD_BYTES,
  MediaError,
  MediaRepository
} from "../../repo/media.repo.ts";
import { fetchRemoteMedia } from "../../ulti/remote-media.ulti.ts";

export interface MediaControllerDeps {
  db?: NewsdifyDatabase;
  uploadsDir?: string;
  emitEvent?: <T = unknown>(event: string, payload: T) => Promise<void>;
  applyFilters?: <T = unknown>(hook: string, initialValue: T) => Promise<T>;
}

const singleFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_MEDIA_UPLOAD_BYTES
  }
}).single("file");

function parseMultipart(req: Request, res: Response): Promise<Express.Multer.File | undefined> {
  return new Promise((resolve, reject) => {
    singleFileUpload(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
          reject(
            new MediaError(
              413,
              `Uploaded file exceeds maximum size of ${MAX_MEDIA_UPLOAD_BYTES} bytes`,
              "PAYLOAD_TOO_LARGE"
            )
          );
          return;
        }
        reject(new MediaError(400, "Invalid multipart upload", "INVALID_UPLOAD"));
        return;
      }
      resolve(req.file);
    });
  });
}

function parseTermIdsField(raw: unknown): string[] {
  if (raw === undefined || raw === null || raw === "") return [];
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.map((item) => String(item).trim()).filter(Boolean);
        }
      } catch {
        throw new MediaError(400, "Invalid termIds JSON array", "INVALID_TERM_IDS");
      }
    }
    return trimmed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  throw new MediaError(400, "Invalid termIds field", "INVALID_TERM_IDS");
}

function handleMediaError(res: Response, err: unknown): void {
  if (err instanceof MediaError) {
    res.status(err.status).json({
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(err.details ?? {})
    });
    return;
  }
  res.status(500).json({ error: "Internal server error" });
}

@Controller("/api/admin/media")
export class MediaController {
  private deps: MediaControllerDeps = {};

  setDependencies(deps: MediaControllerDeps): void {
    this.deps = deps;
  }

  private getRequiredDeps(res: Response): {
    db: NewsdifyDatabase;
    uploadsDir: string;
    emitEvent?: <T = unknown>(event: string, payload: T) => Promise<void>;
    applyFilters?: <T = unknown>(hook: string, initialValue: T) => Promise<T>;
  } | null {
    if (!this.deps.db) {
      res.status(503).json({ error: "Database is not configured" });
      return null;
    }
    if (!this.deps.uploadsDir) {
      res.status(500).json({ error: "Uploads directory is not configured" });
      return null;
    }
    return {
      db: this.deps.db,
      uploadsDir: this.deps.uploadsDir,
      emitEvent: this.deps.emitEvent,
      applyFilters: this.deps.applyFilters
    };
  }

  @Get("/")
  async list(@Req() req: Request, @Res() res: Response): Promise<void> {
    const deps = this.getRequiredDeps(res);
    if (!deps) return;
    const session = await requireAdminAuth(deps.db, req, res);
    if (!session) return;
    if (!requirePermission(session.user, "media:read", undefined, res)) return;

    try {
      const termId = typeof req.query.termId === "string" ? req.query.termId : undefined;
      const q = typeof req.query.q === "string" ? req.query.q : undefined;
      const page = typeof req.query.page === "string" ? req.query.page : undefined;
      const perPage = typeof req.query.perPage === "string" ? req.query.perPage : undefined;
      const result = await new MediaRepository(deps.db, new ConfigService({ db: deps.db }))
        .configure(deps)
        .listMedia({ termId, q, page, perPage });
      res.json(result);
    } catch (err) {
      handleMediaError(res, err);
    }
  }

  @Get("/:id")
  async getOne(@Req() req: Request, @Res() res: Response): Promise<void> {
    const deps = this.getRequiredDeps(res);
    if (!deps) return;
    const session = await requireAdminAuth(deps.db, req, res);
    if (!session) return;
    if (!requirePermission(session.user, "media:read", undefined, res)) return;

    try {
      const item = await new MediaRepository(deps.db, new ConfigService({ db: deps.db }))
        .configure(deps)
        .getMediaById(String(req.params.id));
      res.json({ item });
    } catch (err) {
      handleMediaError(res, err);
    }
  }

  @Post("/")
  async upload(@Req() req: Request, @Res() res: Response): Promise<void> {
    const deps = this.getRequiredDeps(res);
    if (!deps) return;
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }
    const session = await requireAdminAuth(deps.db, req, res);
    if (!session) return;
    if (!requirePermission(session.user, "media:upload", undefined, res)) return;

    try {
      const isJson = Boolean(req.is("application/json"));
      const file = isJson ? undefined : await parseMultipart(req, res);
      const body = (req.body ?? {}) as { imageURL?: unknown; alt?: unknown; termIds?: unknown };
      const alt = typeof body.alt === "string" ? body.alt : undefined;
      const termIds = parseTermIdsField(body.termIds);

      if (file) {
        const item = await new MediaRepository(deps.db, new ConfigService({ db: deps.db }))
          .configure(deps)
          .uploadMedia({
            buffer: file.buffer,
            declaredMimeType: file.mimetype,
            alt,
            termIds,
            actorId: session.user.id
          });
        res.status(201).json({ item });
        return;
      }

      if (typeof body.imageURL === "string" && body.imageURL.trim()) {
        const remote = await fetchRemoteMedia(body.imageURL);
        const item = await new MediaRepository(deps.db, new ConfigService({ db: deps.db }))
          .configure(deps)
          .uploadMedia({
            buffer: remote.buffer,
            declaredMimeType: remote.mimeType,
            alt,
            termIds,
            actorId: session.user.id
          });
        res.status(201).json({ item });
        return;
      }

      res.status(400).json({ error: "Missing required file field 'file'", code: "MISSING_FILE" });
    } catch (err) {
      handleMediaError(res, err);
    }
  }

  @Patch("/:id")
  async update(@Req() req: Request, @Res() res: Response): Promise<void> {
    const deps = this.getRequiredDeps(res);
    if (!deps) return;
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }
    const session = await requireAdminAuth(deps.db, req, res);
    if (!session) return;
    if (!requirePermission(session.user, "media:update", undefined, res)) return;

    const body = (req.body ?? {}) as { alt?: unknown };
    if (typeof body.alt !== "string") {
      res.status(400).json({ error: "alt must be a string" });
      return;
    }

    try {
      const item = await new MediaRepository(deps.db, new ConfigService({ db: deps.db }))
        .configure(deps)
        .updateMediaAlt(String(req.params.id), body.alt);
      res.json({ item });
    } catch (err) {
      handleMediaError(res, err);
    }
  }

  @Put("/:id/terms")
  async updateTerms(@Req() req: Request, @Res() res: Response): Promise<void> {
    const deps = this.getRequiredDeps(res);
    if (!deps) return;
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }
    const session = await requireAdminAuth(deps.db, req, res);
    if (!session) return;
    if (!requirePermission(session.user, "media:link-terms", undefined, res)) return;

    const body = (req.body ?? {}) as { termIds?: unknown };
    if (!Array.isArray(body.termIds) || !body.termIds.every((id) => typeof id === "string")) {
      res.status(400).json({ error: "termIds must be an array of strings" });
      return;
    }

    try {
      const item = await new MediaRepository(deps.db, new ConfigService({ db: deps.db }))
        .configure(deps)
        .replaceMediaTerms(String(req.params.id), body.termIds);
      res.json({ item });
    } catch (err) {
      handleMediaError(res, err);
    }
  }

  @Delete("/:id")
  async remove(@Req() req: Request, @Res() res: Response): Promise<void> {
    const deps = this.getRequiredDeps(res);
    if (!deps) return;
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }
    const session = await requireAdminAuth(deps.db, req, res);
    if (!session) return;
    if (!requirePermission(session.user, "media:delete", undefined, res)) return;

    try {
      const result = await new MediaRepository(deps.db, new ConfigService({ db: deps.db }))
        .configure(deps)
        .deleteMedia(String(req.params.id), session.user.id);
      res.json(result);
    } catch (err) {
      handleMediaError(res, err);
    }
  }
}
