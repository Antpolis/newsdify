import type { AdminUiModuleDefinition } from "../index";
import WorkflowSettingsPanel from "./WorkflowSettingsPanel.vue";

export const workflowAdminUiModule: AdminUiModuleDefinition = {
  id: "workflow",
  routes: [
    {
      path: "/modules/workflow/settings",
      name: "workflow-settings",
      component: WorkflowSettingsPanel
    }
  ],
  settingsPanels: [
    {
      id: "workflow-global-settings",
      title: "Editorial Workflow",
      component: WorkflowSettingsPanel,
      order: 40
    }
  ]
};
