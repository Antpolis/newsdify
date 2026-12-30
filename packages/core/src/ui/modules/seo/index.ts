import type { AdminUiModuleDefinition } from "../index";
import SeoContentPanel from "./SeoContentPanel.vue";
import SeoRedirectsView from "./SeoRedirectsView.vue";
import SeoSettingsPanel from "./SeoSettingsPanel.vue";
import SeoTermPanel from "./SeoTermPanel.vue";

export const seoAdminUiModule: AdminUiModuleDefinition = {
  id: "seo",
  navItems: [
    {
      label: "SEO Redirects",
      to: "/modules/seo/redirects",
      order: 50
    }
  ],
  routes: [
    {
      path: "/modules/seo/settings",
      name: "seo-settings",
      component: SeoSettingsPanel
    },
    {
      path: "/modules/seo/redirects",
      name: "seo-redirects",
      component: SeoRedirectsView
    }
  ],
  settingsPanels: [
    {
      id: "seo-global-settings",
      title: "SEO",
      component: SeoSettingsPanel,
      order: 20
    }
  ],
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
