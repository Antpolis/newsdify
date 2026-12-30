import type { Request, Response } from "express";
import { validate as validateUuid } from "uuid";
import type { CoreModuleContext } from "../../interfaces/index.js";
import { RedirectRepository, type RedirectRecord } from "../../repo/redirect.repo.js";
import { isSafeRedirectTarget } from "../../theme/hierarchy.js";
import {
  normalizePathname,
  RESERVED_URL_PREFIXES
} from "../../theme/url-pattern-registry.js";

type AuthRequest = Request & { user?: { id?: string; role?: string } };

const ALLOWED_STATUS_CODES = new Set([301, 302, 307, 308]);
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const MAX_REDIRECT_HOPS = 20;

function hasRole(req: AuthRequest, allowed: readonly string[]): boolean {
  const role = req.user?.role;
  return typeof role === "string" && allowed.includes(role);
}

export function normalizeFromPath(raw: string): string {
  return normalizePathname(raw.trim());
}

export function isReservedRedirectPath(path: string): boolean {
  const normalized = normalizeFromPath(path);
  return RESERVED_URL_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

export interface ValidatedRedirectInput {
  fromPath: string;
  toPath: string;
  statusCode: number;
}

export type RedirectValidationResult =
  | { ok: true; data: ValidatedRedirectInput }
  | { ok: false; error: string; code: string };

export function validateRedirectInput(body: unknown): RedirectValidationResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return {
      ok: false,
      error: "Request body must be a JSON object",
      code: "INVALID_PAYLOAD"
    };
  }

  const record = body as Record<string, unknown>;
  const rawFrom = typeof record.fromPath === "string" ? record.fromPath.trim() : "";
  const rawTo = typeof record.toPath === "string" ? record.toPath.trim() : "";
  const rawStatus = record.statusCode === undefined ? 301 : record.statusCode;

  if (!rawFrom || !rawFrom.startsWith("/") || rawFrom.startsWith("//") || CONTROL_CHAR_RE.test(rawFrom)) {
    return {
      ok: false,
      error: "fromPath must be a relative path starting with /",
      code: "INVALID_FROM_PATH"
    };
  }

  const fromPath = normalizeFromPath(rawFrom);
  if (isReservedRedirectPath(fromPath)) {
    return {
      ok: false,
      error: `fromPath cannot use reserved prefix: ${fromPath}`,
      code: "RESERVED_PATH"
    };
  }

  if (!rawTo || !isSafeRedirectTarget(rawTo)) {
    return {
      ok: false,
      error: "toPath must be a safe relative path or http(s) URL",
      code: "INVALID_REDIRECT_TARGET"
    };
  }

  if (typeof rawStatus !== "number" || !Number.isInteger(rawStatus) || !ALLOWED_STATUS_CODES.has(rawStatus)) {
    return {
      ok: false,
      error: "statusCode must be one of 301, 302, 307, 308",
      code: "INVALID_STATUS_CODE"
    };
  }

  return {
    ok: true,
    data: {
      fromPath,
      toPath: rawTo,
      statusCode: rawStatus
    }
  };
}

/**
 * Checks whether adding/updating `fromPath -> toPath` creates a self-redirect,
 * a cycle (e.g. A -> B -> A), or a chain exceeding MAX_REDIRECT_HOPS.
 */
export function detectRedirectLoop(
  fromPath: string,
  toPath: string,
  existing: readonly RedirectRecord[],
  excludeId?: string
): { loop: boolean; reason?: string } {
  if (!toPath.startsWith("/")) {
    return { loop: false };
  }

  const normalizedFrom = normalizeFromPath(fromPath);
  let current = normalizeFromPath(toPath);

  if (current === normalizedFrom) {
    return { loop: true, reason: "Self-redirect is not allowed" };
  }

  const byFrom = new Map<string, string>();
  for (const row of existing) {
    if (excludeId && row.id === excludeId) continue;
    byFrom.set(normalizeFromPath(row.fromPath), row.toPath);
  }

  const visited = new Set<string>([normalizedFrom]);
  let hops = 0;

  while (hops < MAX_REDIRECT_HOPS) {
    if (visited.has(current)) {
      return { loop: true, reason: "Redirect chain creates a loop" };
    }
    visited.add(current);

    const next = byFrom.get(current);
    if (!next || !next.startsWith("/")) {
      return { loop: false };
    }

    current = normalizeFromPath(next);
    hops += 1;
  }

  return { loop: true, reason: `Redirect chain exceeds maximum of ${MAX_REDIRECT_HOPS} hops` };
}

function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: string; cause?: { code?: string } }).code ??
    (error as { cause?: { code?: string } }).cause?.code;
  return code === "23505";
}

export function registerSeoRedirectRoutes(
  ctx: CoreModuleContext,
  repoOverride?: RedirectRepository | null
): void {
  const repo = repoOverride !== undefined
    ? repoOverride
    : ctx.db
      ? new RedirectRepository(ctx.db)
      : null;

  const requireRepo = (res: Response): RedirectRepository | null => {
    if (!repo) {
      res.status(503).json({ error: "Database is unavailable for SEO redirects" });
      return null;
    }
    return repo;
  };

  ctx.adminRoutes.get("/redirects", async (req, res) => {
    if (!hasRole(req as AuthRequest, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const redirectRepo = requireRepo(res);
    if (!redirectRepo) return;

    const search = typeof req.query.q === "string" ? req.query.q : undefined;
    const page = Number(req.query.page ?? 1) || 1;
    const perPage = Number(req.query.perPage ?? 25) || 25;

    try {
      const result = await redirectRepo.list({ search, page, perPage });
      res.json(result);
    } catch (error) {
      ctx.logger.error("Failed to list SEO redirects", {
        phase: "redirects.list",
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to list redirects" });
    }
  });

  ctx.adminRoutes.post("/redirects", async (req, res) => {
    const authReq = req as AuthRequest;
    if (!hasRole(authReq, ["admin"])) {
      res.status(403).json({ error: "Forbidden: admin role required" });
      return;
    }
    const redirectRepo = requireRepo(res);
    if (!redirectRepo) return;

    const validated = validateRedirectInput(req.body);
    if (!validated.ok) {
      ctx.logger.warn("Rejected invalid redirect create", {
        reason: validated.code,
        actorUserId: authReq.user?.id
      });
      res.status(400).json({ error: validated.error, code: validated.code });
      return;
    }

    try {
      const existingByFrom = await redirectRepo.findByFromPath(validated.data.fromPath);
      if (existingByFrom) {
        res.status(409).json({
          error: "Redirect already exists for this source path",
          code: "REDIRECT_EXISTS"
        });
        return;
      }

      const all = await redirectRepo.listAll();
      const loopCheck = detectRedirectLoop(validated.data.fromPath, validated.data.toPath, all);
      if (loopCheck.loop) {
        ctx.logger.warn("Rejected redirect loop on create", {
          fromPath: validated.data.fromPath,
          toPath: validated.data.toPath,
          reason: loopCheck.reason,
          actorUserId: authReq.user?.id
        });
        res.status(400).json({
          error: loopCheck.reason ?? "Redirect loop detected",
          code: "REDIRECT_LOOP"
        });
        return;
      }

      const redirect = await redirectRepo.create(validated.data);
      ctx.logger.info("Redirect created", {
        redirectId: redirect.id,
        fromPath: redirect.fromPath,
        toPath: redirect.toPath,
        statusCode: redirect.statusCode,
        actorUserId: authReq.user?.id
      });
      res.status(201).json({ redirect });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        res.status(409).json({
          error: "Redirect already exists for this source path",
          code: "REDIRECT_EXISTS"
        });
        return;
      }
      ctx.logger.error("Failed to create redirect", {
        phase: "redirects.create",
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to create redirect" });
    }
  });

  ctx.adminRoutes.put("/redirects/:id", async (req, res) => {
    const authReq = req as AuthRequest;
    if (!hasRole(authReq, ["admin"])) {
      res.status(403).json({ error: "Forbidden: admin role required" });
      return;
    }
    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid redirect ID" });
      return;
    }
    const redirectRepo = requireRepo(res);
    if (!redirectRepo) return;

    const validated = validateRedirectInput(req.body);
    if (!validated.ok) {
      ctx.logger.warn("Rejected invalid redirect update", {
        redirectId: id,
        reason: validated.code,
        actorUserId: authReq.user?.id
      });
      res.status(400).json({ error: validated.error, code: validated.code });
      return;
    }

    try {
      const current = await redirectRepo.getById(id);
      if (!current) {
        res.status(404).json({ error: "Redirect not found" });
        return;
      }

      const duplicate = await redirectRepo.findByFromPath(validated.data.fromPath);
      if (duplicate && duplicate.id !== id) {
        res.status(409).json({
          error: "Redirect already exists for this source path",
          code: "REDIRECT_EXISTS"
        });
        return;
      }

      const all = await redirectRepo.listAll();
      const loopCheck = detectRedirectLoop(validated.data.fromPath, validated.data.toPath, all, id);
      if (loopCheck.loop) {
        ctx.logger.warn("Rejected redirect loop on update", {
          redirectId: id,
          fromPath: validated.data.fromPath,
          toPath: validated.data.toPath,
          reason: loopCheck.reason,
          actorUserId: authReq.user?.id
        });
        res.status(400).json({
          error: loopCheck.reason ?? "Redirect loop detected",
          code: "REDIRECT_LOOP"
        });
        return;
      }

      const redirect = await redirectRepo.updateById(id, validated.data);
      if (!redirect) {
        res.status(404).json({ error: "Redirect not found" });
        return;
      }
      ctx.logger.info("Redirect updated", {
        redirectId: redirect.id,
        fromPath: redirect.fromPath,
        toPath: redirect.toPath,
        statusCode: redirect.statusCode,
        actorUserId: authReq.user?.id
      });
      res.json({ redirect });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        res.status(409).json({
          error: "Redirect already exists for this source path",
          code: "REDIRECT_EXISTS"
        });
        return;
      }
      ctx.logger.error("Failed to update redirect", {
        phase: "redirects.update",
        redirectId: id,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to update redirect" });
    }
  });

  ctx.adminRoutes.delete("/redirects/:id", async (req, res) => {
    const authReq = req as AuthRequest;
    if (!hasRole(authReq, ["admin"])) {
      res.status(403).json({ error: "Forbidden: admin role required" });
      return;
    }
    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid redirect ID" });
      return;
    }
    const redirectRepo = requireRepo(res);
    if (!redirectRepo) return;

    try {
      const deleted = await redirectRepo.deleteById(id);
      if (!deleted) {
        res.status(404).json({ error: "Redirect not found" });
        return;
      }
      ctx.logger.info("Redirect deleted", {
        redirectId: id,
        actorUserId: authReq.user?.id
      });
      res.json({ deleted: true });
    } catch (error) {
      ctx.logger.error("Failed to delete redirect", {
        phase: "redirects.delete",
        redirectId: id,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to delete redirect" });
    }
  });
}
