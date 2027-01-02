import { ref } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import { authState, loadSession } from "./auth";
import { getAllModuleRoutes, isModuleEnabled } from "./modules";
import LoginView from "./views/LoginView.vue";
import SetupView from "./views/SetupView.vue";
import DashboardView from "./views/DashboardView.vue";
import ContentsListView from "./views/ContentsListView.vue";
import ContentEditorView from "./views/ContentEditorView.vue";
import TermsView from "./views/TermsView.vue";
import MediaView from "./views/MediaView.vue";
import MediaEditView from "./views/MediaEditView.vue";
import MenusView from "./views/MenusView.vue";
import SettingsView from "./views/SettingsView.vue";
import UsersView from "./views/UsersView.vue";

export const router = createRouter({
  history: createWebHistory("/admin/"),
  routes: [
    { path: "/login", name: "login", component: LoginView, meta: { public: true } },
    { path: "/setup", name: "setup", component: SetupView, meta: { public: true } },
    { path: "/", name: "dashboard", component: DashboardView },
    { path: "/contents", name: "contents", component: ContentsListView },
    { path: "/contents/new", name: "content-new", component: ContentEditorView },
    { path: "/contents/:id", name: "content-edit", component: ContentEditorView },
    { path: "/terms", name: "terms", component: TermsView },
    { path: "/media", name: "media", component: MediaView },
    { path: "/media/:id", name: "media-edit", component: MediaEditView },
    { path: "/menus", name: "menus", component: MenusView },
    { path: "/users", name: "users", component: UsersView },
    { path: "/settings", name: "settings", component: SettingsView },
    ...getAllModuleRoutes()
  ]
});

export const isNavigating = ref(false);

router.beforeEach(async (to) => {
  isNavigating.value = true;
  if (!authState.initialized) {
    await loadSession();
  }
  if (to.meta.public) {
    if (to.name === "login" && authState.user) {
      return { name: "dashboard" };
    }
    return true;
  }
  if (!authState.user) {
    return { name: "login", query: { redirect: to.fullPath } };
  }
  if (typeof to.meta.moduleId === "string" && !isModuleEnabled(to.meta.moduleId)) {
    return { name: "dashboard" };
  }
  return true;
});

router.afterEach(() => {
  isNavigating.value = false;
});

router.onError(() => {
  isNavigating.value = false;
});
