import { Service } from "@tsed/di";
import type { MenuDto } from "../../dto/menu.dto.ts";
import { EventHook, type EventCallback } from "../event.hook.ts";

export interface MenuMutationEventPayload {
  menu: MenuDto;
  actorId: string;
}

export interface MenuDeletedEventPayload {
  menuId: string;
  slug: string;
  actorId: string;
}

export const MENU_CREATED_EVENT = "menu.created" as const;
export const MENU_UPDATED_EVENT = "menu.updated" as const;
export const MENU_DELETED_EVENT = "menu.deleted" as const;

@Service()
export class MenuEventHook extends EventHook {
  static readonly NAMESPACE = "menu" as const;

  registerCreated(
    handler: EventCallback<MenuMutationEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MENU_CREATED_EVENT, handler, sourceId, order);
  }

  created(payload: MenuMutationEventPayload): Promise<void> {
    return this.emit(MENU_CREATED_EVENT, payload);
  }

  registerUpdated(
    handler: EventCallback<MenuMutationEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MENU_UPDATED_EVENT, handler, sourceId, order);
  }

  updated(payload: MenuMutationEventPayload): Promise<void> {
    return this.emit(MENU_UPDATED_EVENT, payload);
  }

  registerDeleted(
    handler: EventCallback<MenuDeletedEventPayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(MENU_DELETED_EVENT, handler, sourceId, order);
  }

  deleted(payload: MenuDeletedEventPayload): Promise<void> {
    return this.emit(MENU_DELETED_EVENT, payload);
  }
}
