import { reactive } from "vue";
import { apiFetch, ApiError } from "../api";

export type ModuleActivationSource = "config" | "settings" | "default";

export interface AdminModuleState {
  id: string;
  name: string;
  description: string;
  version: string;
  enabled: boolean;
  source: ModuleActivationSource;
  lockedByConfig: boolean;
}

export const moduleStore = reactive<{
  initialized: boolean;
  loading: boolean;
  error: string | null;
  modules: AdminModuleState[];
}>({
  initialized: false,
  loading: false,
  error: null,
  modules: []
});

export async function loadModules(): Promise<AdminModuleState[]> {
  moduleStore.loading = true;
  moduleStore.error = null;
  try {
    const data = await apiFetch<{ modules: AdminModuleState[] }>("/api/admin/modules");
    moduleStore.modules = Array.isArray(data.modules) ? data.modules : [];
    moduleStore.initialized = true;
    return moduleStore.modules;
  } catch (err) {
    moduleStore.modules = [];
    moduleStore.error =
      err instanceof ApiError ? err.message : "Failed to load core modules";
    moduleStore.initialized = true;
    return [];
  } finally {
    moduleStore.loading = false;
  }
}

export function clearModules(): void {
  moduleStore.initialized = false;
  moduleStore.loading = false;
  moduleStore.error = null;
  moduleStore.modules = [];
}

export function getModuleState(id: string): AdminModuleState | undefined {
  return moduleStore.modules.find((mod) => mod.id === id);
}

export function isModuleEnabled(id: string): boolean {
  return getModuleState(id)?.enabled === true;
}

export async function toggleModule(id: string, enabled: boolean): Promise<AdminModuleState> {
  const updated = await apiFetch<AdminModuleState>(
    `/api/admin/modules/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ enabled })
    }
  );
  const idx = moduleStore.modules.findIndex((mod) => mod.id === id);
  if (idx >= 0) {
    moduleStore.modules[idx] = updated;
  } else {
    moduleStore.modules.push(updated);
  }
  return updated;
}
