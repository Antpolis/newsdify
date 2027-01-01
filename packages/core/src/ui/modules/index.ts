import type { Component } from "vue";
import type { RouteRecordRaw } from "vue-router";
import { multilangAdminUiModule } from "./multilang";
import { seoAdminUiModule } from "./seo";
import { isModuleEnabled } from "./store";
import { workflowAdminUiModule } from "./workflow";

export interface AdminUiNavItem {
  label: string;
  to: string;
  order?: number;
}

export interface AdminUiPanel {
  id: string;
  title: string;
  component: Component;
  order?: number;
}

export interface AdminUiModuleDefinition {
  id: string;
  navItems?: AdminUiNavItem[];
  routes?: RouteRecordRaw[];
  settingsPanels?: AdminUiPanel[];
  contentEditorPanels?: AdminUiPanel[];
  termEditorPanels?: AdminUiPanel[];
}

export const ADMIN_UI_MODULES: readonly AdminUiModuleDefinition[] = [
  seoAdminUiModule,
  multilangAdminUiModule,
  workflowAdminUiModule
];

function sortByOrder<T extends { order?: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.order ?? 10) - (b.order ?? 10));
}

export function getEnabledNavItems(
  modules: readonly AdminUiModuleDefinition[] = ADMIN_UI_MODULES
): Array<AdminUiNavItem & { moduleId: string }> {
  const items: Array<AdminUiNavItem & { moduleId: string }> = [];
  for (const mod of modules) {
    if (!isModuleEnabled(mod.id) || !mod.navItems) continue;
    for (const item of mod.navItems) {
      items.push({ ...item, moduleId: mod.id });
    }
  }
  return sortByOrder(items);
}

export function getAllModuleRoutes(
  modules: readonly AdminUiModuleDefinition[] = ADMIN_UI_MODULES
): RouteRecordRaw[] {
  const routes: RouteRecordRaw[] = [];
  for (const mod of modules) {
    if (!mod.routes) continue;
    for (const route of mod.routes) {
      routes.push({
        ...route,
        meta: {
          ...route.meta,
          moduleId: mod.id
        }
      });
    }
  }
  return routes;
}

function collectEnabledPanels(
  modules: readonly AdminUiModuleDefinition[],
  picker: (mod: AdminUiModuleDefinition) => AdminUiPanel[] | undefined
): Array<AdminUiPanel & { moduleId: string }> {
  const panels: Array<AdminUiPanel & { moduleId: string }> = [];
  for (const mod of modules) {
    if (!isModuleEnabled(mod.id)) continue;
    const list = picker(mod);
    if (!list) continue;
    for (const panel of list) {
      panels.push({ ...panel, moduleId: mod.id });
    }
  }
  return sortByOrder(panels);
}

export function getEnabledSettingsPanels(
  modules: readonly AdminUiModuleDefinition[] = ADMIN_UI_MODULES
): Array<AdminUiPanel & { moduleId: string }> {
  return collectEnabledPanels(modules, (mod) => mod.settingsPanels);
}

export function getEnabledContentEditorPanels(
  modules: readonly AdminUiModuleDefinition[] = ADMIN_UI_MODULES
): Array<AdminUiPanel & { moduleId: string }> {
  return collectEnabledPanels(modules, (mod) => mod.contentEditorPanels);
}

export function getEnabledTermEditorPanels(
  modules: readonly AdminUiModuleDefinition[] = ADMIN_UI_MODULES
): Array<AdminUiPanel & { moduleId: string }> {
  return collectEnabledPanels(modules, (mod) => mod.termEditorPanels);
}

export {
  moduleStore,
  loadModules,
  clearModules,
  getModuleState,
  isModuleEnabled,
  toggleModule,
  type AdminModuleState,
  type ModuleActivationSource
} from "./store";
