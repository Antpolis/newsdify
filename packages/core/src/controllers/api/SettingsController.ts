import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Get, Patch } from "@tsed/schema";
import { and, eq } from "drizzle-orm";
import type { Request, Response } from "express";
import { requireAdminAuth, verifyCsrfRequest } from "../../admin/index.js";
import type { NewsdifyDatabase } from "../../db/client.js";
import { contents } from "../../db/schema/contents.js";
import { SettingsRepository } from "../../repo/settings.repo.js";

export interface SettingsControllerDeps {
  db?: NewsdifyDatabase;
}

export interface SiteSettingsResponse {
  siteName: string | null;
  siteDescription: string | null;
  homePageId: string | null;
}

const ALLOWED_ROLES = new Set(["admin", "editor"]);
const SITE_NAMESPACE = "site";

function formatSiteSettings(data: Record<string, unknown> | null): SiteSettingsResponse {
  return {
    siteName: typeof data?.name === "string" ? data.name : null,
    siteDescription: typeof data?.description === "string" ? data.description : null,
    homePageId: typeof data?.homePageId === "string" ? data.homePageId : null
  };
}

@Controller("/api/admin/settings")
export class SettingsController {
  private deps: SettingsControllerDeps = {};

  setDependencies(deps: SettingsControllerDeps): void {
    this.deps = deps;
  }

  private ensureRole(role: string, res: Response): boolean {
    if (!ALLOWED_ROLES.has(role)) {
      res.status(403).json({ error: "Forbidden" });
      return false;
    }
    return true;
  }

  @Get("/")
  async getSettings(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !this.ensureRole(session.user.role, res)) {
      return;
    }

    try {
      const repo = new SettingsRepository(this.deps.db!);
      const data = await repo.getByNamespace(SITE_NAMESPACE);
      res.status(200).json(formatSiteSettings(data));
    } catch {
      res.status(500).json({ error: "Internal server error" });
    }
  }

  @Patch("/")
  async updateSettings(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !this.ensureRole(session.user.role, res)) {
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const db = this.deps.db!;

    try {
      if ("homePageId" in body && body.homePageId !== null) {
        if (typeof body.homePageId !== "string" || body.homePageId.trim().length === 0) {
          res.status(400).json({ error: "homePageId must be a valid page ID or null" });
          return;
        }
        const [page] = await db
          .select({ id: contents.id, type: contents.type })
          .from(contents)
          .where(and(eq(contents.id, body.homePageId), eq(contents.type, "page")))
          .limit(1);
        if (!page) {
          res.status(400).json({
            error: "homePageId must reference an existing content record with type 'page'"
          });
          return;
        }
      }

      const repo = new SettingsRepository(db);
      const current = (await repo.getByNamespace(SITE_NAMESPACE)) ?? {};
      const next: Record<string, unknown> = { ...current };

      if ("siteName" in body) {
        if (body.siteName === null) {
          delete next.name;
        } else if (typeof body.siteName === "string") {
          next.name = body.siteName.trim();
        } else {
          res.status(400).json({ error: "siteName must be a string or null" });
          return;
        }
      }

      if ("siteDescription" in body) {
        if (body.siteDescription === null) {
          delete next.description;
        } else if (typeof body.siteDescription === "string") {
          next.description = body.siteDescription.trim();
        } else {
          res.status(400).json({ error: "siteDescription must be a string or null" });
          return;
        }
      }

      if ("homePageId" in body) {
        if (body.homePageId === null) {
          delete next.homePageId;
        } else {
          next.homePageId = body.homePageId;
        }
      }

      const saved = await repo.upsertNamespace(SITE_NAMESPACE, next);
      res.status(200).json(formatSiteSettings(saved));
    } catch {
      res.status(500).json({ error: "Internal server error" });
    }
  }
}
