import type { Request, Response } from "express";
import { validate as validateUuid } from "uuid";
import type { CoreModuleContext } from "../../interfaces/index.js";
import type { MultiLangStorage } from "./storage.js";
import { validateLinkTranslationBody, validateMultiLangSettings } from "./validation.js";

type AuthRequest = Request & { user?: { id?: string; role?: string } };

function hasRole(req: AuthRequest, allowed: readonly string[]): boolean {
  const role = req.user?.role;
  return typeof role === "string" && allowed.includes(role);
}

export function registerMultiLangAdminRoutes(
  ctx: CoreModuleContext,
  storage: MultiLangStorage | null
): void {
  const requireStorage = (res: Response): MultiLangStorage | null => {
    if (!storage) {
      res.status(503).json({ error: "Database is unavailable for Multi-Lang module" });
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
      const settings = await store.getSettings();
      res.json({ settings });
    } catch (error) {
      ctx.logger.error("Failed to load Multi-Lang settings", {
        phase: "settings.get",
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to load Multi-Lang settings" });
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

    const validated = validateMultiLangSettings(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error, details: validated.details });
      return;
    }

    try {
      const settings = await store.saveSettings(validated.data);
      ctx.logger.info("Multi-Lang settings updated", {
        actorUserId: authReq.user?.id,
        defaultLocale: settings.defaultLocale,
        localeCount: settings.locales.length,
        prefixDefaultLocale: settings.prefixDefaultLocale
      });
      res.json({ settings });
    } catch (error) {
      ctx.logger.error("Failed to save Multi-Lang settings", {
        phase: "settings.put",
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to save Multi-Lang settings" });
    }
  });

  ctx.adminRoutes.get("/translations/content/:id", async (req, res) => {
    if (!hasRole(req as AuthRequest, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid content ID" });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      const result = await store.getContentTranslations(id);
      if (!result) {
        res.status(404).json({ error: "Content not found" });
        return;
      }
      res.json(result);
    } catch (error) {
      ctx.logger.error("Failed to load content translations", {
        phase: "translations.content.get",
        contentId: id,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to load content translations" });
    }
  });

  ctx.adminRoutes.post("/translations/content/:id/link", async (req, res) => {
    const authReq = req as AuthRequest;
    if (!hasRole(authReq, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid content ID" });
      return;
    }
    const validated = validateLinkTranslationBody(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      const result = await store.linkContentTranslation(id, validated.data.targetId);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error, details: result.details });
        return;
      }
      ctx.logger.info("Content translation linked", {
        actorUserId: authReq.user?.id,
        entityType: "content",
        entityId: id,
        targetId: validated.data.targetId,
        translationGroupId: result.data.translationGroupId,
        action: "link"
      });
      res.json(result.data);
    } catch (error) {
      ctx.logger.error("Failed to link content translation", {
        phase: "translations.content.link",
        contentId: id,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to link content translation" });
    }
  });

  ctx.adminRoutes.delete("/translations/content/:id/link", async (req, res) => {
    const authReq = req as AuthRequest;
    if (!hasRole(authReq, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid content ID" });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      const unlinked = await store.unlinkContentTranslation(id);
      if (!unlinked) {
        res.status(404).json({ error: "Content not found" });
        return;
      }
      ctx.logger.info("Content translation unlinked", {
        actorUserId: authReq.user?.id,
        entityType: "content",
        entityId: id,
        action: "unlink"
      });
      res.json({ ok: true, entityId: id, translationGroupId: null });
    } catch (error) {
      ctx.logger.error("Failed to unlink content translation", {
        phase: "translations.content.unlink",
        contentId: id,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to unlink content translation" });
    }
  });

  ctx.adminRoutes.get("/translations/term/:id", async (req, res) => {
    if (!hasRole(req as AuthRequest, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid term ID" });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      const result = await store.getTermTranslations(id);
      if (!result) {
        res.status(404).json({ error: "Term not found" });
        return;
      }
      res.json(result);
    } catch (error) {
      ctx.logger.error("Failed to load term translations", {
        phase: "translations.term.get",
        termId: id,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to load term translations" });
    }
  });

  ctx.adminRoutes.post("/translations/term/:id/link", async (req, res) => {
    const authReq = req as AuthRequest;
    if (!hasRole(authReq, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid term ID" });
      return;
    }
    const validated = validateLinkTranslationBody(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      const result = await store.linkTermTranslation(id, validated.data.targetId);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error, details: result.details });
        return;
      }
      ctx.logger.info("Term translation linked", {
        actorUserId: authReq.user?.id,
        entityType: "term",
        entityId: id,
        targetId: validated.data.targetId,
        translationGroupId: result.data.translationGroupId,
        action: "link"
      });
      res.json(result.data);
    } catch (error) {
      ctx.logger.error("Failed to link term translation", {
        phase: "translations.term.link",
        termId: id,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to link term translation" });
    }
  });

  ctx.adminRoutes.delete("/translations/term/:id/link", async (req, res) => {
    const authReq = req as AuthRequest;
    if (!hasRole(authReq, ["admin", "editor"])) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid term ID" });
      return;
    }
    const store = requireStorage(res);
    if (!store) return;

    try {
      const unlinked = await store.unlinkTermTranslation(id);
      if (!unlinked) {
        res.status(404).json({ error: "Term not found" });
        return;
      }
      ctx.logger.info("Term translation unlinked", {
        actorUserId: authReq.user?.id,
        entityType: "term",
        entityId: id,
        action: "unlink"
      });
      res.json({ ok: true, entityId: id, translationGroupId: null });
    } catch (error) {
      ctx.logger.error("Failed to unlink term translation", {
        phase: "translations.term.unlink",
        termId: id,
        error: error instanceof Error ? error.message : String(error)
      });
      res.status(500).json({ error: "Failed to unlink term translation" });
    }
  });
}
