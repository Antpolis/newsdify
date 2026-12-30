import type { Request, Response } from "express";
import { validate as validateUuid } from "uuid";
import type { CoreModuleContext } from "../../interfaces/index.js";
import type { SeoStorage } from "./storage.js";
import { validateSeoEntityMeta, validateSeoGlobalSettings } from "./validation.js";

type AuthRequest = Request & { user?: { id?: string; role?: string } };

function hasRole(req: AuthRequest, allowed: readonly string[]): boolean {
  const role = req.user?.role;
  return typeof role === "string" && allowed.includes(role);
}

export function registerSeoAdminRoutes(ctx: CoreModuleContext, storage: SeoStorage | null): void {
  const requireStorage = (res: Response): SeoStorage | null => {
    if (!storage) {
      res.status(503).json({ error: "Database is unavailable for SEO module" });
      return null;
    }
    return storage;
  };

  ctx.adminRoutes.get("/settings", async (req, res) => {
    if (!hasRole(req as AuthRequest, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      const settings = await store.getGlobalSettings();
      res.json({ settings });
    } catch (error) {
      ctx.logger.error("Failed to load SEO settings", {
        phase: "settings.get",
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to load SEO settings" });
    }
  });

  ctx.adminRoutes.put("/settings", async (req, res) => {
    const authReq = req as AuthRequest;
    if (!hasRole(authReq, ["admin"])) {
      res.status(403).json({ error: "Forbidden: admin role required" });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    const validated = validateSeoGlobalSettings(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error, details: validated.details });
      return;
    }

    try {
      const settings = await store.saveGlobalSettings(validated.data);
      ctx.logger.info("Global SEO settings updated", {
        actorUserId: authReq.user?.id
      });
      res.json({ settings });
    } catch (error) {
      ctx.logger.error("Failed to save SEO settings", {
        phase: "settings.put",
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to save SEO settings" });
    }
  });

  ctx.adminRoutes.get("/content/:contentId", async (req, res) => {
    if (!hasRole(req as AuthRequest, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const contentId = String(req.params.contentId ?? "");
    if (!validateUuid(contentId)) {
      res.status(400).json({ error: "Invalid content ID" });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      if (!(await store.contentExists(contentId))) {
        res.status(404).json({ error: "Content not found" });
        return;
      }
      const seo = await store.getContentSeo(contentId);
      res.json({ seo });
    } catch (error) {
      ctx.logger.error("Failed to load content SEO metadata", {
        phase: "content.get",
        contentId,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to load content SEO metadata" });
    }
  });

  ctx.adminRoutes.put("/content/:contentId", async (req, res) => {
    const authReq = req as AuthRequest;
    if (!hasRole(authReq, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const contentId = String(req.params.contentId ?? "");
    if (!validateUuid(contentId)) {
      res.status(400).json({ error: "Invalid content ID" });
      return;
    }
    const validated = validateSeoEntityMeta(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error, details: validated.details });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      if (!(await store.contentExists(contentId))) {
        res.status(404).json({ error: "Content not found" });
        return;
      }
      const seo = await store.saveContentSeo(contentId, validated.data);
      ctx.logger.info("Content SEO metadata updated", {
        contentId,
        actorUserId: authReq.user?.id
      });
      res.json({ seo });
    } catch (error) {
      ctx.logger.error("Failed to save content SEO metadata", {
        phase: "content.put",
        contentId,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to save content SEO metadata" });
    }
  });

  ctx.adminRoutes.get("/term/:termId", async (req, res) => {
    if (!hasRole(req as AuthRequest, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const termId = String(req.params.termId ?? "");
    if (!validateUuid(termId)) {
      res.status(400).json({ error: "Invalid term ID" });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      if (!(await store.termExists(termId))) {
        res.status(404).json({ error: "Term not found" });
        return;
      }
      const seo = await store.getTermSeo(termId);
      res.json({ seo });
    } catch (error) {
      ctx.logger.error("Failed to load term SEO metadata", {
        phase: "term.get",
        termId,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to load term SEO metadata" });
    }
  });

  ctx.adminRoutes.put("/term/:termId", async (req, res) => {
    const authReq = req as AuthRequest;
    if (!hasRole(authReq, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const termId = String(req.params.termId ?? "");
    if (!validateUuid(termId)) {
      res.status(400).json({ error: "Invalid term ID" });
      return;
    }
    const validated = validateSeoEntityMeta(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error, details: validated.details });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      if (!(await store.termExists(termId))) {
        res.status(404).json({ error: "Term not found" });
        return;
      }
      const seo = await store.saveTermSeo(termId, validated.data);
      ctx.logger.info("Term SEO metadata updated", {
        termId,
        actorUserId: authReq.user?.id
      });
      res.json({ seo });
    } catch (error) {
      ctx.logger.error("Failed to save term SEO metadata", {
        phase: "term.put",
        termId,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to save term SEO metadata" });
    }
  });
}
