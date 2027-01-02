import { Controller } from "@tsed/di";
import { Req, Res } from "@tsed/platform-http";
import { Delete, Get, Patch, Post } from "@tsed/schema";
import type { Request, Response } from "express";
import { validate as validateUuid } from "uuid";
import {
  requireAdminAuth,
  requirePermission,
  verifyCsrfRequest
} from "../../admin/index.js";
import type { NewsdifyDatabase } from "../../db/client.js";
import {
  MENU_CREATED_EVENT,
  MENU_DELETED_EVENT,
  MENU_UPDATED_EVENT,
  MenuEventHook
} from "../../hooks/event/menu-event.hook.js";
import {
  MENU_BEFORE_SAVE_FILTER,
  MenuFilterHook
} from "../../hooks/filter/menu-filter.hook.js";
import { MenuRepository } from "../../repo/menu.repo.js";
import {
  MenuService,
  type CreateMenuInput,
  type MenuServiceError,
  type UpdateMenuInput
} from "../../service/menu.service.js";

export interface MenuControllerDeps {
  db?: NewsdifyDatabase;
  menuService?: MenuService;
  applyFilters?: <T>(hook: string, value: T) => Promise<T>;
  emitEvent?: (hook: string, payload: unknown) => Promise<void>;
}

function isMenuServiceError(error: unknown): error is MenuServiceError {
  return (
    error instanceof Error &&
    typeof (error as Partial<MenuServiceError>).statusCode === "number"
  );
}

function parsePositiveInt(raw: unknown): number | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

@Controller("/api/admin/menus")
export class MenuController {
  private deps: MenuControllerDeps = {};

  setDependencies(deps: MenuControllerDeps): void {
    this.deps = deps;
  }

  private getService(): MenuService {
    if (this.deps.menuService) {
      return this.deps.menuService;
    }

    const repo = new MenuRepository(this.deps.db!);
    const events = new MenuEventHook();
    const filters = new MenuFilterHook();

    if (this.deps.applyFilters) {
      const applyFilters = this.deps.applyFilters;
      filters.registerBeforeSave((payload) =>
        applyFilters(MENU_BEFORE_SAVE_FILTER, payload)
      );
    }

    if (this.deps.emitEvent) {
      const emitEvent = this.deps.emitEvent;
      events.registerCreated((payload) => emitEvent(MENU_CREATED_EVENT, payload));
      events.registerUpdated((payload) => emitEvent(MENU_UPDATED_EVENT, payload));
      events.registerDeleted((payload) => emitEvent(MENU_DELETED_EVENT, payload));
    }

    return new MenuService(repo, events, filters);
  }

  private handleError(error: unknown, res: Response): void {
    if (isMenuServiceError(error)) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    res.status(500).json({ error: "Internal server error" });
  }

  @Get("/")
  async listMenus(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "menu:read", undefined, res)) {
      return;
    }

    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const lang = typeof req.query.lang === "string" ? req.query.lang : undefined;
    const page = parsePositiveInt(req.query.page);
    const perPage = parsePositiveInt(req.query.perPage);

    try {
      const result = await this.getService().listMenus({ q, lang, page, perPage });
      res.status(200).json(result);
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Get("/:id")
  async getMenu(@Req() req: Request, @Res() res: Response): Promise<void> {
    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "menu:read", undefined, res)) {
      return;
    }

    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid menu ID" });
      return;
    }

    try {
      const menu = await this.getService().getAdminMenuById(id);
      if (!menu) {
        res.status(404).json({ error: "Menu not found" });
        return;
      }
      res.status(200).json({ menu });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Post("/")
  async createMenu(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "menu:create", undefined, res)) {
      return;
    }

    const body = (req.body ?? {}) as CreateMenuInput;

    try {
      const menu = await this.getService().createMenu(body, session.user.id);
      res.status(201).json({ menu });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Patch("/:id")
  async updateMenu(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "menu:update", undefined, res)) {
      return;
    }

    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid menu ID" });
      return;
    }

    const body = (req.body ?? {}) as UpdateMenuInput;

    try {
      const menu = await this.getService().updateMenu(id, body, session.user.id);
      if (!menu) {
        res.status(404).json({ error: "Menu not found" });
        return;
      }
      res.status(200).json({ menu });
    } catch (error) {
      this.handleError(error, res);
    }
  }

  @Delete("/:id")
  async deleteMenu(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!verifyCsrfRequest(req)) {
      res.status(403).json({ error: "CSRF validation failed" });
      return;
    }

    const session = await requireAdminAuth(this.deps.db, req, res);
    if (!session || !requirePermission(session.user, "menu:delete", undefined, res)) {
      return;
    }

    const id = String(req.params.id ?? "");
    if (!validateUuid(id)) {
      res.status(400).json({ error: "Invalid menu ID" });
      return;
    }

    try {
      const deleted = await this.getService().deleteMenu(id, session.user.id);
      if (!deleted) {
        res.status(404).json({ error: "Menu not found" });
        return;
      }
      res.status(204).end();
    } catch (error) {
      this.handleError(error, res);
    }
  }
}
