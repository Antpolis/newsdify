import type { AdminUiModuleDefinition } from "../index";
import WorkflowEditorPanel from "./WorkflowEditorPanel.vue";
import WorkflowQueueView from "./WorkflowQueueView.vue";
import WorkflowSettingsPanel from "./WorkflowSettingsPanel.vue";

export const workflowAdminUiModule: AdminUiModuleDefinition = {
  id: "workflow",
  navItems: [
    {
      label: "Editorial Workflow",
      to: "/workflow",
      order: 35
    }
  ],
  routes: [
    {
      path: "/workflow",
      name: "workflow-queue",
      component: WorkflowQueueView
    },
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
  ],
  contentEditorPanels: [
    {
      id: "workflow-review-panel",
      title: "Editorial Workflow",
      component: WorkflowEditorPanel,
      order: 10
    }
  ]
};
