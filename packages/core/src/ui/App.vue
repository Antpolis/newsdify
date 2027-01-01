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
const contentsExpanded = ref(false);
const termsExpanded = ref(false);
const modulesExpanded = ref(false);
const contentsHovered = ref(false);
const termsHovered = ref(false);
const modulesHovered = ref(false);

const isContentsRoute = computed(() => route.path.startsWith("/contents"));
const isTermsRoute = computed(() => route.path.startsWith("/terms"));
const isModuleRouteActive = computed(() =>
  moduleNavItems.value.some((item) => route.path === item.to || route.path.startsWith(`${item.to}/`))
);

const firstTaxonomy = computed(() => metaState.taxonomies[0]?.name ?? "category");

const activeContentType = computed(() =>
  route.path === "/contents" && typeof route.query.type === "string" ? route.query.type : ""
);

const activeTaxonomy = computed(() => {
  if (route.path !== "/terms") return "";
  return typeof route.query.taxonomy === "string" && route.query.taxonomy
    ? route.query.taxonomy
    : firstTaxonomy.value;
});

const showContentsSubmenu = computed(
  () => contentsExpanded.value || contentsHovered.value || isContentsRoute.value
);
const showTermsSubmenu = computed(
  () => termsExpanded.value || termsHovered.value || isTermsRoute.value
);
const showModulesSubmenu = computed(
  () => modulesExpanded.value || modulesHovered.value || isModuleRouteActive.value
);

watch(
  () => route.fullPath,
  () => {
    mobileOpen.value = false;
  }
);

function handleContentsClick() {
  contentsExpanded.value = true;
}

function handleTermsClick() {
  termsExpanded.value = true;
}

function handleLocaleChange(event: Event) {
  const target = event.target as HTMLSelectElement;
  setLocale(target.value as AdminLocale);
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
      <header class="mobile-header">
        <button
          type="button"
          class="mobile-menu-btn"
          :aria-expanded="mobileOpen"
          aria-controls="admin-sidebar"
          aria-label="Toggle navigation"
          @click="mobileOpen = !mobileOpen"
        >
          ☰
        </button>
        <router-link to="/" class="sidebar-brand">{{ t("app.brand") }}</router-link>
      </header>

      <div v-if="mobileOpen" class="sidebar-backdrop" @click="mobileOpen = false" />

      <aside id="admin-sidebar" :class="['sidebar', { open: mobileOpen }]">
        <div class="sidebar-header">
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
          <router-link to="/" class="sidebar-link" exact-active-class="router-link-active">
            {{ t("nav.dashboard") }}
          </router-link>

          <div
            class="sidebar-group"
            @mouseenter="contentsHovered = true"
            @mouseleave="contentsHovered = false"
            @focusin="contentsHovered = true"
            @focusout="contentsHovered = false"
          >
            <div class="sidebar-group-header">
              <router-link
                to="/contents"
                class="sidebar-link sidebar-group-link"
                :class="{ 'router-link-active': isContentsRoute && !activeContentType }"
                @click="handleContentsClick"
              >
                {{ t("nav.contents") }}
              </router-link>
              <button
                type="button"
                class="sidebar-group-toggle"
                :aria-expanded="showContentsSubmenu"
                aria-label="Toggle contents submenu"
                @click="contentsExpanded = !contentsExpanded"
              >
                {{ showContentsSubmenu ? "▾" : "▸" }}
              </button>
            </div>
            <div v-show="showContentsSubmenu" class="sidebar-submenu">
              <router-link
                to="/contents"
                class="sidebar-sublink"
                :class="{ 'router-link-active': route.path === '/contents' && !activeContentType }"
              >
                All {{ t("nav.contents") }}
              </router-link>
              <router-link
                v-for="ct in metaState.contentTypes"
                :key="ct.name"
                :to="{ path: '/contents', query: { type: ct.name } }"
                class="sidebar-sublink"
                :class="{ 'router-link-active': activeContentType === ct.name }"
              >
                {{ ct.pluralLabel || `${ct.label}s` }}
              </router-link>
            </div>
          </div>

          <div
            class="sidebar-group"
            @mouseenter="termsHovered = true"
            @mouseleave="termsHovered = false"
            @focusin="termsHovered = true"
            @focusout="termsHovered = false"
          >
            <div class="sidebar-group-header">
              <router-link
                :to="{ path: '/terms', query: { taxonomy: firstTaxonomy } }"
                class="sidebar-link sidebar-group-link"
                :class="{ 'router-link-active': isTermsRoute }"
                @click="handleTermsClick"
              >
                {{ t("nav.terms") }}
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
                v-for="tax in metaState.taxonomies"
                :key="tax.name"
                :to="{ path: '/terms', query: { taxonomy: tax.name } }"
                class="sidebar-sublink"
                :class="{ 'router-link-active': activeTaxonomy === tax.name }"
              >
                {{ tax.pluralLabel || `${tax.label}s` }}
              </router-link>
            </div>
          </div>

          <router-link to="/media" class="sidebar-link">{{ t("nav.media") }}</router-link>
          <router-link
            v-if="authState.user.role === 'admin' || authState.user.role === 'editor'"
            to="/menus"
            class="sidebar-link"
          >
            {{ t("nav.menus") }}
          </router-link>
          <router-link v-if="authState.user.role === 'admin'" to="/users" class="sidebar-link">
            {{ t("nav.users") }}
          </router-link>

          <div
            v-if="moduleNavItems.length > 0"
            class="sidebar-group"
            @mouseenter="modulesHovered = true"
            @mouseleave="modulesHovered = false"
            @focusin="modulesHovered = true"
            @focusout="modulesHovered = false"
          >
            <div class="sidebar-group-header">
              <button
                type="button"
                class="sidebar-link sidebar-group-link sidebar-btn-link"
                :class="{ 'router-link-active': isModuleRouteActive }"
                :aria-expanded="showModulesSubmenu"
                @click="modulesExpanded = !modulesExpanded"
              >
                {{ t("nav.modules") }}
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

          <router-link to="/settings" class="sidebar-link">{{ t("nav.settings") }}</router-link>
          <router-link to="/setup" class="sidebar-link">{{ t("nav.setup") }}</router-link>
        </nav>

        <div class="sidebar-footer">
          <select
            class="locale-switcher"
            :value="locale"
            :aria-label="t('app.localeSwitcher')"
            @change="handleLocaleChange"
          >
            <option v-for="code in supportedLocales" :key="code" :value="code">
              {{ localeLabels[code] }}
            </option>
          </select>
          <div class="sidebar-user">
            <div class="sidebar-user-email">{{ authState.user.email }}</div>
            <div class="muted">{{ authState.user.role }}</div>
          </div>
          <button type="button" class="btn btn-sm sidebar-logout" @click="handleLogout">
            {{ t("auth.logout") }}
          </button>
        </div>
      </aside>
    </template>

    <main :class="authState.user ? 'main-content' : ''">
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
  background: linear-gradient(90deg, #2563eb 0%, #60a5fa 50%, #2563eb 100%);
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
