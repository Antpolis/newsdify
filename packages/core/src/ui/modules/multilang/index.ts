import type { AdminUiModuleDefinition } from "../index";
import MultiLangContentPanel from "./MultiLangContentPanel.vue";
import MultiLangSettingsPanel from "./MultiLangSettingsPanel.vue";
import MultiLangTermPanel from "./MultiLangTermPanel.vue";

export const multilangAdminUiModule: AdminUiModuleDefinition = {
  id: "multilang",
  routes: [
    {
      path: "/modules/multilang/settings",
      name: "multilang-settings",
      component: MultiLangSettingsPanel
    }
  ],
  settingsPanels: [
    {
      id: "multilang-global-settings",
      title: "Multi-Lang",
      component: MultiLangSettingsPanel,
      order: 30
    }
  ],
  contentEditorPanels: [
    {
      id: "multilang-translations",
      title: "Translations",
      component: MultiLangContentPanel,
      order: 30
    }
  ],
  termEditorPanels: [
    {
      id: "multilang-translations",
      title: "Translations",
      component: MultiLangTermPanel,
      order: 30
    }
  ]
};
