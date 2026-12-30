<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import { authState, logout } from "./auth";
import { type AdminLocale, useI18n } from "./i18n";
import { getEnabledNavItems } from "./modules";
import { isNavigating } from "./router";

const router = useRouter();
const { locale, setLocale, supportedLocales, localeLabels, t } = useI18n();
const moduleNavItems = computed(() => getEnabledNavItems());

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
          <router-link
            v-for="item in moduleNavItems"
            :key="`${item.moduleId}-${item.to}`"
            :to="item.to"
          >
            {{ item.label }}
          </router-link>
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
