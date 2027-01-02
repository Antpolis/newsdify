<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { authState, logout } from "./auth";
import { type AdminLocale, useI18n } from "./i18n";
import { metaState } from "./meta";
import { getEnabledNavItems } from "./modules";
import { isNavigating } from "./router";

const router = useRouter();
const route = useRoute();
const { locale, setLocale, supportedLocales, localeLabels, t } = useI18n();
const moduleNavItems = computed(() => getEnabledNavItems());

const mobileOpen = ref(false);
const sidebarCollapsed = ref(false);
const headerSearch = ref("");
const themeVersion = ref<"light" | "dark">("light");
const expandedContentTypes = ref<Record<string, boolean>>({});
const termsExpanded = ref(false);
const modulesExpanded = ref(false);

const ARTICLE_TAXONOMIES = new Set(["category", "tag"]);

const articleTaxonomies = computed(() =>
  metaState.taxonomies.filter((tax) => ARTICLE_TAXONOMIES.has(tax.name))
);
const otherTaxonomies = computed(() =>
  metaState.taxonomies.filter((tax) => !ARTICLE_TAXONOMIES.has(tax.name))
);
const firstOtherTaxonomy = computed(() => otherTaxonomies.value[0]?.name ?? "");

const isTermsRoute = computed(() => route.path.startsWith("/terms"));
const isModuleRouteActive = computed(() =>
  moduleNavItems.value.some((item) => route.path === item.to || route.path.startsWith(`${item.to}/`))
);

const pageUsageTitle = computed(() => {
  if (route.path === "/") return t("nav.dashboard");
  if (route.path === "/contents/new") {
    const ct = typeof route.query.type === "string"
      ? metaState.contentTypes.find((c) => c.name === route.query.type)
      : null;
    return ct ? `Add ${ct.label}` : "Add Content";
  }
  if (route.path.startsWith("/contents/")) return "Edit Content";
  if (route.path.startsWith("/contents")) {
    const ct = activeContentType.value
      ? metaState.contentTypes.find((c) => c.name === activeContentType.value)
      : null;
    return ct ? `Manage ${ct.pluralLabel || `${ct.label}s`}` : "Manage Contents";
  }
  if (route.path.startsWith("/terms")) {
    const tax = activeTaxonomy.value
      ? metaState.taxonomies.find((x) => x.name === activeTaxonomy.value)
      : null;
    return tax ? `Manage ${tax.pluralLabel || `${tax.label}s`}` : "Manage Terms";
  }
  if (route.path.startsWith("/media/")) return "Edit Media";
  if (route.path.startsWith("/media")) return "Media Library";
  if (route.path.startsWith("/menus")) return "Menu Builder";
  if (route.path.startsWith("/users")) return "Manage Users";
  if (route.path.startsWith("/settings")) return "Site Settings";
  if (route.path.startsWith("/setup")) return "Setup Wizard";
  return breadcrumbCurrent.value;
});

const breadcrumbCurrent = computed(() => {
  if (route.path === "/") return t("nav.dashboard");
  if (route.path.startsWith("/contents/new")) return "Add Content";
  if (route.path.startsWith("/contents/")) return "Edit Content";
  if (route.path.startsWith("/contents")) {
    const ct = activeContentType.value
      ? metaState.contentTypes.find((c) => c.name === activeContentType.value)
      : null;
    return ct ? (ct.pluralLabel || `${ct.label}s`) : t("nav.contents");
  }
  if (route.path.startsWith("/terms")) {
    const tax = activeTaxonomy.value
      ? metaState.taxonomies.find((x) => x.name === activeTaxonomy.value)
      : null;
    return tax ? (tax.pluralLabel || `${tax.label}s`) : t("nav.terms");
  }
  if (route.path.startsWith("/media/")) return "Edit Media";
  if (route.path.startsWith("/media")) return t("nav.media");
  if (route.path.startsWith("/menus")) return t("nav.menus");
  if (route.path.startsWith("/users")) return t("nav.users");
  if (route.path.startsWith("/settings")) return t("nav.settings");
  if (route.path.startsWith("/setup")) return t("nav.setup");
  const mod = moduleNavItems.value.find(
    (item) => route.path === item.to || route.path.startsWith(`${item.to}/`)
  );
  return mod ? mod.label : t("nav.dashboard");
});

const firstTaxonomy = computed(() => metaState.taxonomies[0]?.name ?? "category");

const activeContentType = computed(() =>
  route.path === "/contents" && typeof route.query.type === "string" ? route.query.type : ""
);

const activeNewContentType = computed(() =>
  route.path === "/contents/new" && typeof route.query.type === "string" ? route.query.type : ""
);

const activeTaxonomy = computed(() => {
  if (route.path !== "/terms") return "";
  return typeof route.query.taxonomy === "string" && route.query.taxonomy
    ? route.query.taxonomy
    : firstTaxonomy.value;
});

const isArticleTaxonomyRoute = computed(
  () => isTermsRoute.value && ARTICLE_TAXONOMIES.has(activeTaxonomy.value)
);

const isOtherTermsRoute = computed(
  () => isTermsRoute.value && !ARTICLE_TAXONOMIES.has(activeTaxonomy.value)
);

function isContentTypeActive(typeName: string): boolean {
  if (activeContentType.value === typeName || activeNewContentType.value === typeName) {
    return true;
  }
  return typeName === "article" && isArticleTaxonomyRoute.value;
}

function isContentTypeSubmenuOpen(typeName: string): boolean {
  return Boolean(expandedContentTypes.value[typeName]) || isContentTypeActive(typeName);
}

function toggleContentTypeSubmenu(typeName: string) {
  expandedContentTypes.value[typeName] = !expandedContentTypes.value[typeName];
}

const showTermsSubmenu = computed(
  () => termsExpanded.value || isOtherTermsRoute.value
);
const showModulesSubmenu = computed(
  () => modulesExpanded.value || isModuleRouteActive.value
);

watch(
  () => route.fullPath,
  () => {
    mobileOpen.value = false;
  }
);

function handleTermsClick() {
  termsExpanded.value = !termsExpanded.value;
}

function handleLocaleChange(event: Event) {
  const target = event.target as HTMLSelectElement;
  setLocale(target.value as AdminLocale);
}

function toggleSidebar() {
  if (typeof window !== "undefined" && window.innerWidth <= 767) {
    mobileOpen.value = !mobileOpen.value;
  } else {
    sidebarCollapsed.value = !sidebarCollapsed.value;
  }
}

function submitHeaderSearch() {
  const q = headerSearch.value.trim();
  router.push(q ? { path: "/contents", query: { q } } : { path: "/contents" });
}

function toggleThemeVersion() {
  themeVersion.value = themeVersion.value === "light" ? "dark" : "light";
  if (typeof document !== "undefined") {
    document.body.setAttribute("data-theme-version", themeVersion.value);
  }
}

async function handleLogout() {
  await logout();
  router.push({ name: "login" });
}
</script>

<template>
  <div :class="['app-shell', authState.user ? 'has-sidebar' : '']">
    <div v-if="isNavigating" class="nav-progress-bar" :aria-label="t('app.loadingPage')" />

    <template v-if="authState.user">
      <header class="w3-topbar">
        <div :class="['w3-topbar-brand', { 'is-collapsed': sidebarCollapsed }]">
          <router-link to="/" class="w3-brand-link">
            <span class="w3-brand-mark" aria-hidden="true">N</span>
            <span v-show="!sidebarCollapsed" class="w3-brand-text">{{ t("app.brand") }}</span>
          </router-link>
          <button
            type="button"
            class="w3-hamburger-btn"
            :aria-expanded="!sidebarCollapsed"
            aria-controls="admin-sidebar"
            aria-label="Toggle navigation"
            @click="toggleSidebar"
          >
            ☰
          </button>
        </div>

        <form class="w3-topbar-search" role="search" @submit.prevent="submitHeaderSearch">
          <input
            v-model="headerSearch"
            type="search"
            placeholder="Search content..."
            aria-label="Search content"
            class="w3-topbar-search-input"
          />
        </form>

        <div class="w3-topbar-actions">
          <button
            type="button"
            class="w3-topbar-theme-btn"
            :aria-label="themeVersion === 'light' ? 'Switch to dark mode' : 'Switch to light mode'"
            :title="themeVersion === 'light' ? 'Dark mode' : 'Light mode'"
            @click="toggleThemeVersion"
          >
            {{ themeVersion === "light" ? "☾" : "☀" }}
          </button>
          <select
            class="locale-switcher w3-topbar-select"
            :value="locale"
            :aria-label="t('app.localeSwitcher')"
            @change="handleLocaleChange"
          >
            <option v-for="code in supportedLocales" :key="code" :value="code">
              {{ localeLabels[code] }}
            </option>
          </select>
          <div class="w3-topbar-user">
            <span class="w3-topbar-email">{{ authState.user.email }}</span>
            <span class="w3-topbar-role">{{ authState.user.role }}</span>
          </div>
          <button type="button" class="w3-topbar-logout" @click="handleLogout">
            {{ t("auth.logout") }}
          </button>
        </div>
      </header>

      <div v-if="mobileOpen" class="sidebar-backdrop" @click="mobileOpen = false" />

      <div :class="['w3-body', { 'is-sidebar-collapsed': sidebarCollapsed }]">
        <aside id="admin-sidebar" :class="['sidebar', { open: mobileOpen, collapsed: sidebarCollapsed }]">
          <div class="sidebar-mobile-header">
            <router-link to="/" class="sidebar-brand">{{ t("app.brand") }}</router-link>
            <button
              type="button"
              class="mobile-close-btn"
              aria-label="Close navigation"
              @click="mobileOpen = false"
            >
              ✕
            </button>
          </div>

          <nav class="sidebar-nav" aria-label="Admin navigation">
            <div class="sidebar-section-title">CMS</div>
            <router-link to="/" class="sidebar-link" exact-active-class="router-link-active">
              <svg class="w3-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
              <span>{{ t("nav.dashboard") }}</span>
            </router-link>

            <div
              v-for="ct in metaState.contentTypes"
              :key="ct.name"
              class="sidebar-group"
            >
              <div class="sidebar-group-header">
                <router-link
                  :to="{ path: '/contents', query: { type: ct.name } }"
                  class="sidebar-link sidebar-group-link"
                  :class="{ 'router-link-active': isContentTypeActive(ct.name) }"
                  @click="expandedContentTypes[ct.name] = true"
                >
                  <svg
                    v-if="ct.name === 'page'"
                    class="w3-nav-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                  >
                    <rect x="4" y="4" width="16" height="16" rx="2" />
                    <line x1="8" y1="9" x2="16" y2="9" />
                    <line x1="8" y1="13" x2="16" y2="13" />
                    <line x1="8" y1="17" x2="12" y2="17" />
                  </svg>
                  <svg
                    v-else
                    class="w3-nav-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                  >
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <line x1="16" y1="13" x2="8" y2="13" />
                    <line x1="16" y1="17" x2="8" y2="17" />
                  </svg>
                  <span>{{ ct.pluralLabel || `${ct.label}s` }}</span>
                </router-link>
                <button
                  type="button"
                  class="sidebar-group-toggle"
                  :aria-expanded="isContentTypeSubmenuOpen(ct.name)"
                  :aria-label="`Toggle ${ct.pluralLabel || `${ct.label}s`} submenu`"
                  @click="toggleContentTypeSubmenu(ct.name)"
                >
                  {{ isContentTypeSubmenuOpen(ct.name) ? "▾" : "▸" }}
                </button>
              </div>
              <div v-show="isContentTypeSubmenuOpen(ct.name)" class="sidebar-submenu">
                <router-link
                  :to="{ path: '/contents', query: { type: ct.name } }"
                  class="sidebar-sublink"
                  :class="{ 'router-link-active': route.path === '/contents' && activeContentType === ct.name }"
                >
                  All {{ ct.pluralLabel || `${ct.label}s` }}
                </router-link>
                <router-link
                  :to="{ path: '/contents/new', query: { type: ct.name } }"
                  class="sidebar-sublink"
                  :class="{ 'router-link-active': route.path === '/contents/new' && activeNewContentType === ct.name }"
                >
                  Add New
                </router-link>
                <template v-if="ct.name === 'article'">
                  <router-link
                    v-for="tax in articleTaxonomies"
                    :key="tax.name"
                    :to="{ path: '/terms', query: { taxonomy: tax.name } }"
                    class="sidebar-sublink"
                    :class="{ 'router-link-active': activeTaxonomy === tax.name }"
                  >
                    {{ tax.pluralLabel || `${tax.label}s` }}
                  </router-link>
                </template>
              </div>
            </div>

            <div v-if="otherTaxonomies.length > 0" class="sidebar-group">
              <div class="sidebar-group-header">
                <router-link
                  :to="{ path: '/terms', query: { taxonomy: firstOtherTaxonomy } }"
                  class="sidebar-link sidebar-group-link"
                  :class="{ 'router-link-active': isOtherTermsRoute }"
                  @click="handleTermsClick"
                >
                  <svg class="w3-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
                  <span>{{ t("nav.terms") }}</span>
                </router-link>
                <button
                  type="button"
                  class="sidebar-group-toggle"
                  :aria-expanded="showTermsSubmenu"
                  aria-label="Toggle terms submenu"
                  @click="termsExpanded = !termsExpanded"
                >
                  {{ showTermsSubmenu ? "▾" : "▸" }}
                </button>
              </div>
              <div v-show="showTermsSubmenu" class="sidebar-submenu">
                <router-link
                  v-for="tax in otherTaxonomies"
                  :key="tax.name"
                  :to="{ path: '/terms', query: { taxonomy: tax.name } }"
                  class="sidebar-sublink"
                  :class="{ 'router-link-active': activeTaxonomy === tax.name }"
                >
                  {{ tax.pluralLabel || `${tax.label}s` }}
                </router-link>
              </div>
            </div>

            <router-link to="/media" class="sidebar-link">
              <svg class="w3-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
              <span>{{ t("nav.media") }}</span>
            </router-link>

            <router-link
              v-if="authState.user.role === 'admin' || authState.user.role === 'editor'"
              to="/menus"
              class="sidebar-link"
            >
              <svg class="w3-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
              <span>{{ t("nav.menus") }}</span>
            </router-link>

            <div class="sidebar-section-title">SYSTEM</div>
            <router-link v-if="authState.user.role === 'admin'" to="/users" class="sidebar-link">
              <svg class="w3-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
              <span>{{ t("nav.users") }}</span>
            </router-link>

            <div
              v-if="moduleNavItems.length > 0"
              class="sidebar-group"
            >
              <div class="sidebar-group-header">
                <button
                  type="button"
                  class="sidebar-link sidebar-group-link sidebar-btn-link"
                  :class="{ 'router-link-active': isModuleRouteActive }"
                  :aria-expanded="showModulesSubmenu"
                  @click="modulesExpanded = !modulesExpanded"
                >
                  <svg class="w3-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
                  <span>{{ t("nav.modules") }}</span>
                </button>
                <button
                  type="button"
                  class="sidebar-group-toggle"
                  :aria-expanded="showModulesSubmenu"
                  aria-label="Toggle modules submenu"
                  @click="modulesExpanded = !modulesExpanded"
                >
                  {{ showModulesSubmenu ? "▾" : "▸" }}
                </button>
              </div>
              <div v-show="showModulesSubmenu" class="sidebar-submenu">
                <router-link
                  v-for="item in moduleNavItems"
                  :key="`${item.moduleId}-${item.to}`"
                  :to="item.to"
                  class="sidebar-sublink"
                  :class="{
                    'router-link-active': route.path === item.to || route.path.startsWith(`${item.to}/`)
                  }"
                >
                  {{ item.label }}
                </router-link>
              </div>
            </div>

            <router-link to="/settings" class="sidebar-link">
              <svg class="w3-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
              <span>{{ t("nav.settings") }}</span>
            </router-link>
            <router-link to="/setup" class="sidebar-link">
              <svg class="w3-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
              <span>{{ t("nav.setup") }}</span>
            </router-link>
          </nav>
        </aside>

        <div class="w3-workspace">
          <div class="w3-breadcrumb" aria-label="Breadcrumb">
            <h1 class="w3-page-title">{{ pageUsageTitle }}</h1>
            <div class="w3-breadcrumb-trail">
              <router-link to="/" class="w3-breadcrumb-root">CMS</router-link>
              <span class="w3-breadcrumb-sep">/</span>
              <span class="w3-breadcrumb-current">{{ breadcrumbCurrent }}</span>
            </div>
          </div>

          <main class="main-content">
            <div v-if="!authState.initialized" class="boot-loading">{{ t("app.loading") }}</div>
            <router-view v-else />
          </main>

          <footer class="w3-footer">
            <span>Copyright &copy; {{ t("app.brand") }}</span>
          </footer>
        </div>
      </div>
    </template>

    <main v-else>
      <div v-if="!authState.initialized" class="boot-loading">{{ t("app.loading") }}</div>
      <router-view v-else />
    </main>
  </div>
</template>

<style scoped>
.nav-progress-bar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
  z-index: 1000;
  background: linear-gradient(90deg, #0d99ff 0%, #58bad7 50%, #0d99ff 100%);
  background-size: 200% 100%;
  animation: nav-progress-slide 1s linear infinite;
}

.boot-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 60vh;
  color: #64748b;
  font-size: 0.95rem;
}

@keyframes nav-progress-slide {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}
</style>
