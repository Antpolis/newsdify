import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Get } from "@tsed/schema";
import type { Request, Response } from "express";
import type { NewsdifyDatabase } from "../../db/client.js";
import {
  DEFAULT_CONTENT_STATUSES,
  DEFAULT_CONTENT_TYPES,
  DEFAULT_TERM_TAXONOMIES,
  DEFAULT_USER_ROLES
} from "../../hooks/filter/index.ts";
import {
  getRolePermissions,
  requireAdminAuth
} from "../../admin/index.js";

export interface MetaControllerDeps {
  db?: NewsdifyDatabase;
}

@Controller("/api/admin")
export class MetaController {
  private deps: MetaControllerDeps = {};

  setDependencies(deps: MetaControllerDeps): void {
    this.deps = deps;
  }

  @Get("/meta")
  async getMeta(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session) {
      return;
    }

    res.status(200).json({
      contentTypes: [...DEFAULT_CONTENT_TYPES],
      contentStatuses: [...DEFAULT_CONTENT_STATUSES],
      taxonomies: [...DEFAULT_TERM_TAXONOMIES],
      roles: [...DEFAULT_USER_ROLES],
      currentUserPermissions: getRolePermissions(session.user.role)
    });
  }
}
