import type { AdminUiModuleDefinition } from "../index";
import SeoContentPanel from "./SeoContentPanel.vue";
import SeoTermPanel from "./SeoTermPanel.vue";

export const seoAdminUiModule: AdminUiModuleDefinition = {
  id: "seo",
  contentEditorPanels: [
    {
      id: "seo-meta",
      title: "SEO",
      component: SeoContentPanel,
      order: 20
    }
  ],
  termEditorPanels: [
    {
      id: "seo-meta",
      title: "SEO",
      component: SeoTermPanel,
      order: 20
    }
  ]
};
