import type { RouteRecordRaw } from "vue-router";
import {
  collectAllModuleRoutes,
  collectEnabledMenuEditorPanels,
  collectEnabledNavItems,
  collectEnabledPanels,
  type AdminUiModuleDefinition,
  type AdminUiNavItem,
  type AdminUiPanel
} from "./registry.ts";
import { seoAdminUiModule } from "./seo";
import { workflowAdminUiModule } from "./workflow";

export type { AdminUiModuleDefinition, AdminUiNavItem, AdminUiPanel };

export const ADMIN_UI_MODULES: readonly AdminUiModuleDefinition[] = [
  seoAdminUiModule,
  workflowAdminUiModule
];

export function getEnabledNavItems(
  modules: readonly AdminUiModuleDefinition[] = ADMIN_UI_MODULES
): Array<AdminUiNavItem & { moduleId: string }> {
  return collectEnabledNavItems(modules);
}

export function getAllModuleRoutes(
  modules: readonly AdminUiModuleDefinition[] = ADMIN_UI_MODULES
): RouteRecordRaw[] {
  return collectAllModuleRoutes(modules);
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

export function getEnabledMenuEditorPanels(
  modules: readonly AdminUiModuleDefinition[] = ADMIN_UI_MODULES
): Array<AdminUiPanel & { moduleId: string }> {
  return collectEnabledMenuEditorPanels(modules);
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
