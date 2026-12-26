import { Service } from "@tsed/di";
import { FilterHook, type FilterCallback } from "../filter.hook.ts";
import type { MetadataOption } from "./content-filter.hook.ts";

export const DEFAULT_USER_ROLES: readonly MetadataOption[] = [
  { name: "admin", label: "Administrator" },
  { name: "editor", label: "Editor" },
  { name: "author", label: "Author" }
];

export const USER_ROLES_FILTER = "user.roles" as const;

@Service()
export class UserFilterHook extends FilterHook {
  static readonly NAMESPACE = "user" as const;

  registerRoles(
    handler: FilterCallback<MetadataOption[]>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(USER_ROLES_FILTER, handler, sourceId, order);
  }

  getRoles(): Promise<MetadataOption[]> {
    return this.apply(USER_ROLES_FILTER, [...DEFAULT_USER_ROLES]);
  }
}
