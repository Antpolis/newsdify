import type { AdminUiModuleDefinition } from "../index";
import WorkflowBuilderView from "./WorkflowBuilderView.vue";
import WorkflowDefinitionsView from "./WorkflowDefinitionsView.vue";
import WorkflowEditorPanel from "./WorkflowEditorPanel.vue";
import WorkflowQueueView from "./WorkflowQueueView.vue";
import WorkflowRunsView from "./WorkflowRunsView.vue";
import WorkflowSettingsPanel from "./WorkflowSettingsPanel.vue";
import WorkflowTriageView from "./WorkflowTriageView.vue";

export const workflowAdminUiModule: AdminUiModuleDefinition = {
  id: "workflow",
  navItems: [
    {
      label: "Editorial Workflow",
      to: "/workflow",
      order: 35
    },
    {
      label: "Workflow Builder",
      to: "/workflow/definitions",
      order: 36
    },
    {
      label: "Triage Queue",
      to: "/workflow/triage",
      order: 37
    },
    {
      label: "Workflow Runs",
      to: "/workflow/runs",
      order: 38
    }
  ],
  routes: [
    {
      path: "/workflow",
      name: "workflow-queue",
      component: WorkflowQueueView
    },
    {
      path: "/workflow/definitions",
      name: "workflow-definitions",
      component: WorkflowDefinitionsView
    },
    {
      path: "/workflow/definitions/:id",
      name: "workflow-builder",
      component: WorkflowBuilderView
    },
    {
      path: "/workflow/triage",
      name: "workflow-triage",
      component: WorkflowTriageView
    },
    {
      path: "/workflow/runs",
      name: "workflow-runs",
      component: WorkflowRunsView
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
