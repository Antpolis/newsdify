import { reactive } from "vue";
import { apiFetch, ApiError } from "./api";
import { clearMeta, loadMeta } from "./meta";
import { clearModules, loadModules } from "./modules/store";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

export const authState = reactive<{
  initialized: boolean;
  user: AdminUser | null;
  permissions: string[];
}>({
  initialized: false,
  user: null,
  permissions: []
});

export async function loadSession(): Promise<AdminUser | null> {
  try {
    const data = await apiFetch<{ user: AdminUser; permissions: string[] }>("/api/auth/me");
    authState.user = data.user;
    authState.permissions = data.permissions ?? [];
    authState.initialized = true;
    await Promise.all([
      loadMeta(),
      isAdminOrEditor() ? loadModules() : Promise.resolve(clearModules())
    ]);
    return data.user;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      authState.user = null;
      authState.permissions = [];
      clearMeta();
      authState.initialized = true;
      return null;
    }
    authState.user = null;
    authState.permissions = [];
    clearMeta();
    clearModules();
    authState.initialized = true;
    return null;
  }
}

export async function login(email: string, password: string): Promise<AdminUser> {
  const data = await apiFetch<{ user: AdminUser }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password })
  });
  authState.user = data.user;
  await loadSession();
  return data.user;
}

export async function logout(): Promise<void> {
  try {
    await apiFetch("/api/auth/logout", { method: "POST" });
  } finally {
    authState.user = null;
    authState.permissions = [];
    clearMeta();
    clearModules();
  }
}

export function hasPermission(permission: string): boolean {
  return authState.permissions.includes(permission);
}

export function isAdminOrEditor(): boolean {
  return authState.user?.role === "admin" || authState.user?.role === "editor";
}

export function canEditContent(authorId: string | null | undefined): boolean {
  if (!authState.user) return false;
  if (isAdminOrEditor()) return true;
  return authState.user.id === authorId;
}
