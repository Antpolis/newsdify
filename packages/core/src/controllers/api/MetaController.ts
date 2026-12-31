import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Get } from "@tsed/schema";
import type { Request, Response } from "express";
import type { NewsdifyDatabase } from "../../db/client.js";
import {
  CONTENT_STATUSES_FILTER,
  CONTENT_TYPES_FILTER,
  DEFAULT_CONTENT_STATUSES,
  DEFAULT_CONTENT_TYPES,
  DEFAULT_TERM_TAXONOMIES,
  DEFAULT_USER_ROLES,
  TERM_TAXONOMIES_FILTER,
  USER_ROLES_FILTER,
  type MetadataOption
} from "../../hooks/filter/index.ts";
import {
  getRolePermissions,
  requireAdminAuth
} from "../../admin/index.js";

export interface MetaControllerDeps {
  db?: NewsdifyDatabase;
  applyFilters?: <T>(hook: string, value: T) => Promise<T>;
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

    const apply = this.deps.applyFilters;
    const [contentTypes, contentStatuses, taxonomies, roles] = await Promise.all([
      apply
        ? apply<MetadataOption[]>(CONTENT_TYPES_FILTER, [...DEFAULT_CONTENT_TYPES])
        : Promise.resolve([...DEFAULT_CONTENT_TYPES]),
      apply
        ? apply<MetadataOption[]>(CONTENT_STATUSES_FILTER, [...DEFAULT_CONTENT_STATUSES])
        : Promise.resolve([...DEFAULT_CONTENT_STATUSES]),
      apply
        ? apply<MetadataOption[]>(TERM_TAXONOMIES_FILTER, [...DEFAULT_TERM_TAXONOMIES])
        : Promise.resolve([...DEFAULT_TERM_TAXONOMIES]),
      apply
        ? apply<MetadataOption[]>(USER_ROLES_FILTER, [...DEFAULT_USER_ROLES])
        : Promise.resolve([...DEFAULT_USER_ROLES])
    ]);

    res.status(200).json({
      contentTypes,
      contentStatuses,
      taxonomies,
      roles,
      currentUserPermissions: getRolePermissions(session.user.role)
    });
  }
}
