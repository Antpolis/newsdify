export type AdminPermission =
  | "content:read"
  | "content:create"
  | "content:update"
  | "content:delete"
  | "content:link-terms"
  | "content:link-media"
  | "term:read"
  | "term:create"
  | "term:update"
  | "term:delete"
  | "media:read"
  | "media:upload"
  | "media:update"
  | "media:delete"
  | "media:link-terms"
  | "user:read"
  | "user:create"
  | "user:update"
  | "user:delete"
  | "menu:read"
  | "menu:create"
  | "menu:update"
  | "menu:delete";

export interface AdminUserContext {
  readonly id: string;
  readonly role: string;
}

export interface ResourceOwnerContext {
  readonly authorId?: string | null;
}

const ADMIN_ONLY_PERMISSIONS: readonly AdminPermission[] = [
  "user:read",
  "user:create",
  "user:update",
  "user:delete"
];

const EDITOR_PERMISSIONS: readonly AdminPermission[] = [
  "content:read",
  "content:create",
  "content:update",
  "content:delete",
  "content:link-terms",
  "content:link-media",
  "term:read",
  "term:create",
  "term:update",
  "term:delete",
  "media:read",
  "media:upload",
  "media:update",
  "media:delete",
  "media:link-terms",
  "menu:read",
  "menu:create",
  "menu:update",
  "menu:delete"
];

const ALL_PERMISSIONS: readonly AdminPermission[] = [
  ...EDITOR_PERMISSIONS,
  ...ADMIN_ONLY_PERMISSIONS
];

const AUTHOR_PERMISSIONS: readonly AdminPermission[] = [
  "content:read",
  "content:create",
  "content:update",
  "content:delete",
  "content:link-terms",
  "content:link-media",
  "term:read",
  "media:read",
  "media:upload"
];

const AUTHOR_OWN_SCOPED = new Set<AdminPermission>([
  "content:update",
  "content:delete",
  "content:link-terms",
  "content:link-media"
]);

const ROLE_PERMISSIONS = new Map<string, readonly AdminPermission[]>([
  ["admin", ALL_PERMISSIONS],
  ["editor", EDITOR_PERMISSIONS],
  ["author", AUTHOR_PERMISSIONS]
]);

export function getRolePermissions(role: string): AdminPermission[] {
  return [...(ROLE_PERMISSIONS.get(role) ?? [])];
}

export function canPerform(
  user: AdminUserContext,
  permission: AdminPermission,
  resource?: ResourceOwnerContext
): boolean {
  const perms = ROLE_PERMISSIONS.get(user.role);
  if (!perms || !perms.includes(permission)) {
    return false;
  }

  if (user.role === "author" && AUTHOR_OWN_SCOPED.has(permission)) {
    return Boolean(resource?.authorId) && resource?.authorId === user.id;
  }

  return true;
}
