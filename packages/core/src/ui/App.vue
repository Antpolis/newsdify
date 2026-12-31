<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { authState, logout } from "./auth";
import { type AdminLocale, useI18n } from "./i18n";
import { getEnabledNavItems } from "./modules";
import { isNavigating } from "./router";

const router = useRouter();
const route = useRoute();
const { locale, setLocale, supportedLocales, localeLabels, t } = useI18n();
const moduleNavItems = computed(() => getEnabledNavItems());
const modulesMenuOpen = ref(false);
const modulesMenuRef = ref<HTMLElement | null>(null);

const isModuleRouteActive = computed(() =>
  moduleNavItems.value.some((item) => route.path === item.to || route.path.startsWith(`${item.to}/`)),
);

watch(
  () => route.fullPath,
  () => {
    modulesMenuOpen.value = false;
  },
);

function handleDocumentClick(event: MouseEvent) {
  if (!modulesMenuOpen.value) return;
  const target = event.target as Node | null;
  if (modulesMenuRef.value && target && !modulesMenuRef.value.contains(target)) {
    modulesMenuOpen.value = false;
  }
}

onMounted(() => {
  document.addEventListener("click", handleDocumentClick);
});

onBeforeUnmount(() => {
  document.removeEventListener("click", handleDocumentClick);
});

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
  <div class="app-shell">
    <div v-if="isNavigating" class="nav-progress-bar" :aria-label="t('app.loadingPage')" />

    <header v-if="authState.user" class="topbar">
      <div class="actions">
        <router-link to="/" class="topbar-brand">{{ t("app.brand") }}</router-link>
        <nav class="topbar-nav">
          <router-link to="/" exact-active-class="router-link-active">{{
            t("nav.dashboard")
          }}</router-link>
          <router-link to="/contents">{{ t("nav.contents") }}</router-link>
          <router-link to="/terms">{{ t("nav.terms") }}</router-link>
          <router-link to="/media">{{ t("nav.media") }}</router-link>
          <router-link v-if="authState.user.role === 'admin'" to="/users">{{
            t("nav.users")
          }}</router-link>
          <div v-if="moduleNavItems.length > 0" ref="modulesMenuRef" class="nav-dropdown">
            <button
              type="button"
              class="nav-dropdown-trigger"
              :class="{ 'router-link-active': isModuleRouteActive }"
              aria-haspopup="true"
              :aria-expanded="modulesMenuOpen"
              @click="modulesMenuOpen = !modulesMenuOpen"
            >
              {{ t("nav.modules") }} ▾
            </button>
            <div v-if="modulesMenuOpen" class="nav-dropdown-menu" role="menu">
              <router-link
                v-for="item in moduleNavItems"
                :key="`${item.moduleId}-${item.to}`"
                :to="item.to"
                class="nav-dropdown-item"
                role="menuitem"
                @click="modulesMenuOpen = false"
              >
                {{ item.label }}
              </router-link>
            </div>
          </div>
          <router-link to="/settings">{{ t("nav.settings") }}</router-link>
          <router-link to="/setup">{{ t("nav.setup") }}</router-link>
        </nav>
      </div>
      <div class="topbar-user">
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
        <span>{{ authState.user.email }} ({{ authState.user.role }})</span>
        <button type="button" class="btn btn-sm" @click="handleLogout">
          {{ t("auth.logout") }}
        </button>
      </div>
    </header>

    <main :class="authState.user ? 'main-content' : ''">
      <div v-if="!authState.initialized" class="boot-loading">{{ t("app.loading") }}</div>
      <router-view v-else />
    </main>
  </div>
</template>

<style scoped>
.nav-dropdown {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.nav-dropdown-trigger {
  background: transparent;
  border: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
  padding: 0.35rem 0.5rem;
  border-radius: 4px;
}

.nav-dropdown-trigger:hover {
  background: rgba(255, 255, 255, 0.08);
}

.nav-dropdown-menu {
  position: absolute;
  top: 100%;
  left: 0;
  min-width: 180px;
  margin-top: 0.25rem;
  padding: 0.25rem 0;
  background: #1e293b;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
  z-index: 100;
  display: flex;
  flex-direction: column;
}

.nav-dropdown-item {
  padding: 0.45rem 0.85rem;
  white-space: nowrap;
  text-decoration: none;
  color: inherit;
}

.nav-dropdown-item:hover {
  background: rgba(255, 255, 255, 0.08);
}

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
