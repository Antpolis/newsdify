import { createRouter, createWebHistory } from "vue-router";
import { authState, loadSession } from "./auth";
import LoginView from "./views/LoginView.vue";
import SetupView from "./views/SetupView.vue";
import DashboardView from "./views/DashboardView.vue";
import ContentsListView from "./views/ContentsListView.vue";
import ContentEditorView from "./views/ContentEditorView.vue";
import TermsView from "./views/TermsView.vue";
import MediaView from "./views/MediaView.vue";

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
    { path: "/media", name: "media", component: MediaView }
  ]
});

router.beforeEach(async (to) => {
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
  return true;
});
