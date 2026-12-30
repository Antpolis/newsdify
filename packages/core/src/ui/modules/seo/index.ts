import type { AdminUiModuleDefinition } from "../index";
import SeoRedirectsView from "./SeoRedirectsView.vue";
import SeoSettingsPanel from "./SeoSettingsPanel.vue";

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
  ]
};
