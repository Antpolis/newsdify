import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Get, Patch } from "@tsed/schema";
import type { Request, Response } from "express";
import { requireAdminAuth, verifyCsrfRequest } from "../../admin/index.js";
import type { NewsdifyDatabase } from "../../db/client.js";
import { ModuleLockedError, ModuleNotFoundError } from "../../interfaces/index.js";
import type { ModuleManager } from "../../modules/module-manager.js";

export interface ModulesControllerDeps {
  db?: NewsdifyDatabase;
  moduleManager?: ModuleManager;
  logger?: {
    info?: (message: string, meta?: Record<string, unknown>) => void;
    warn?: (message: string, meta?: Record<string, unknown>) => void;
    error?: (message: string, meta?: Record<string, unknown>) => void;
  };
}

const READ_ALLOWED_ROLES = new Set(["admin", "editor"]);

@Controller("/api/admin/modules")
export class ModulesController {
  private deps: ModulesControllerDeps = {};

  setDependencies(deps: ModulesControllerDeps): void {
    this.deps = deps;
  }

  @Get("/")
  async listModules(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session) {
      return;
    }
    if (!READ_ALLOWED_ROLES.has(session.user.role)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const modules = this.deps.moduleManager ? this.deps.moduleManager.listModules() : [];
    res.status(200).json({ modules });
  }

  @Patch("/:id")
  async updateModule(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session) {
      return;
    }
    if (session.user.role !== "admin") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    const moduleId = req.params.id;
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.enabled !== "boolean") {
      res.status(400).json({ error: "enabled must be a boolean" });
      return;
    }

    if (!this.deps.moduleManager) {
      res.status(503).json({ error: "Database unavailable" });
      return;
    }

    const previousEnabled = this.deps.moduleManager.getModuleState(moduleId)?.enabled;

    try {
      const updated = await this.deps.moduleManager.setModuleEnabled(moduleId, body.enabled);
      this.deps.logger?.info?.("Core module activation updated", {
        moduleId,
        previousEnabled,
        nextEnabled: updated.enabled,
        actorUserId: session.user.id
      });
      res.status(200).json(updated);
    } catch (err) {
      if (err instanceof ModuleNotFoundError) {
        res.status(404).json({ error: "Module not found", moduleId });
        return;
      }
      if (err instanceof ModuleLockedError) {
        this.deps.logger?.warn?.("Attempted to toggle config-locked module", {
          moduleId,
          actorUserId: session.user.id
        });
        res.status(409).json({
          error: "Module activation is locked by newsdify.config.json",
          code: "MODULE_LOCKED_BY_CONFIG",
          moduleId
        });
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("Database unavailable")) {
        res.status(503).json({ error: "Database unavailable" });
        return;
      }
      this.deps.logger?.error?.("Failed to update module activation", {
        moduleId,
        error: message
      });
      res.status(500).json({ error: "Internal server error" });
    }
  }
}
