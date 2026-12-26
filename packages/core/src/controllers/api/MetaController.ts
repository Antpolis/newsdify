import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Get } from "@tsed/schema";
import type { Request, Response } from "express";
import type { NewsdifyDatabase } from "../../db/client.js";
import {
  contentStatusRegistry,
  contentTypeRegistry,
  getRolePermissions,
  requireAdminAuth,
  termTaxonomyRegistry,
  userRoleRegistry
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
      contentTypes: contentTypeRegistry.list(),
      contentStatuses: contentStatusRegistry.list(),
      taxonomies: termTaxonomyRegistry.list(),
      roles: userRoleRegistry.list(),
      currentUserPermissions: getRolePermissions(session.user.role)
    });
  }
}
