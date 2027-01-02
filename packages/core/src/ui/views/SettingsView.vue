<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { apiFetch, ApiError } from "../api";
import { authState } from "../auth";
import AsyncEntityPicker, { type EntityPickerItem } from "../components/AsyncEntityPicker.vue";
import { W3Badge, W3Button, W3Card } from "../components/w3";
import MultiLangSettingsPanel from "../multilang/MultiLangSettingsPanel.vue";
import {
  getEnabledSettingsPanels,
  loadModules,
  moduleStore,
  toggleModule,
  type AdminModuleState
} from "../modules";

interface SiteSettings {
  siteName: string | null;
  siteDescription: string | null;
  homePageId: string | null;
}

interface PageSummary {
  id: string;
  title: string;
  slug: string;
  status: string;
}

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const message = ref<string | null>(null);

const siteName = ref("");
const siteDescription = ref("");
const homePageId = ref("");

async function fetchPages(q: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams();
  params.set("type", "page");
  params.set("perPage", "20");
  if (q) params.set("q", q);
  const res = await apiFetch<{ items: PageSummary[] }>(`/api/admin/contents?${params.toString()}`);
  return (res.items ?? []).map((p) => ({
    id: p.id,
    label: p.title,
    sublabel: p.status
  }));
}

async function hydratePage(id: string): Promise<EntityPickerItem | null> {
  try {
    const p = await apiFetch<PageSummary>(`/api/admin/contents/${id}`);
    return { id: p.id, label: p.title, sublabel: p.status };
  } catch {
    return null;
  }
}

const moduleError = ref<string | null>(null);
const moduleMessage = ref<string | null>(null);
const togglingModuleId = ref<string | null>(null);
const isAdmin = computed(() => authState.user?.role === "admin");
const moduleSettingsPanels = computed(() => getEnabledSettingsPanels());
const activeTab = ref("all");

function formatToggleError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 409) {
      return "This module is managed by newsdify.config.json and cannot be toggled here.";
    }
    if (err.status === 403) {
      return "Only administrators can enable or disable core modules.";
    }
    if (err.status === 503) {
      return "Database is unavailable. Module changes cannot be persisted right now.";
    }
    return err.message;
  }
  return "Failed to update module state";
}

async function handleToggleModule(mod: AdminModuleState) {
  if (mod.lockedByConfig || !isAdmin.value || togglingModuleId.value) return;
  togglingModuleId.value = mod.id;
  moduleError.value = null;
  moduleMessage.value = null;
  try {
    const updated = await toggleModule(mod.id, !mod.enabled);
    moduleMessage.value = `${updated.name} ${updated.enabled ? "enabled" : "disabled"}.`;
  } catch (err) {
    moduleError.value = formatToggleError(err);
  } finally {
    togglingModuleId.value = null;
  }
}

async function loadData() {
  loading.value = true;
  error.value = null;
  try {
    const settings = await apiFetch<SiteSettings>("/api/admin/settings");
    siteName.value = settings.siteName ?? "";
    siteDescription.value = settings.siteDescription ?? "";
    homePageId.value = settings.homePageId ?? "";
    await loadModules();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load settings";
  } finally {
    loading.value = false;
  }
}

async function handleSave() {
  saving.value = true;
  error.value = null;
  message.value = null;
  try {
    const updated = await apiFetch<SiteSettings>("/api/admin/settings", {
      method: "PATCH",
      body: JSON.stringify({
        siteName: siteName.value.trim() || null,
        siteDescription: siteDescription.value.trim() || null,
        homePageId: homePageId.value || null
      })
    });
    siteName.value = updated.siteName ?? "";
    siteDescription.value = updated.siteDescription ?? "";
    homePageId.value = updated.homePageId ?? "";
    message.value = "Settings saved.";
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to save settings";
  } finally {
    saving.value = false;
  }
}

onMounted(loadData);
</script>

<template>
  <section class="settings-view">
    <p v-if="loading" class="muted">Loading settings…</p>

    <template v-else>
      <!-- W3CRM Horizontal Settings Tabs (setting.html pattern) -->
      <nav class="w3-tabs" aria-label="Settings sections">
        <button
          type="button"
          :class="['w3-tab-btn', { 'is-active': activeTab === 'all' }]"
          @click="activeTab = 'all'"
        >
          All
        </button>
        <button
          type="button"
          :class="['w3-tab-btn', { 'is-active': activeTab === 'general' }]"
          @click="activeTab = 'general'"
        >
          General
        </button>
        <button
          type="button"
          :class="['w3-tab-btn', { 'is-active': activeTab === 'modules' }]"
          @click="activeTab = 'modules'"
        >
          Core Modules
        </button>
        <button
          type="button"
          :class="['w3-tab-btn', { 'is-active': activeTab === 'languages' }]"
          @click="activeTab = 'languages'"
        >
          Languages
        </button>
        <button
          v-for="panel in moduleSettingsPanels"
          :key="`${panel.moduleId}-${panel.id}`"
          type="button"
          :class="['w3-tab-btn', { 'is-active': activeTab === `${panel.moduleId}-${panel.id}` }]"
          @click="activeTab = `${panel.moduleId}-${panel.id}`"
        >
          {{ panel.title }}
        </button>
      </nav>

      <div :class="activeTab === 'all' ? 'settings-grid-4' : ''">
        <!-- General Settings Card -->
        <W3Card v-if="activeTab === 'all' || activeTab === 'general'" title="General Site Settings">
          <form @submit.prevent="handleSave">
            <div v-if="error" class="alert alert-error">{{ error }}</div>
            <div v-if="message" class="alert alert-success">{{ message }}</div>

            <div class="form-group">
              <label for="s-site-name">Site Name</label>
              <input id="s-site-name" v-model="siteName" type="text" placeholder="My Publication" />
            </div>

            <div class="form-group">
              <label for="s-home-page">Home Page</label>
              <AsyncEntityPicker
                v-model="homePageId"
                input-id="s-home-page"
                :fetch-items="fetchPages"
                :hydrate-item="hydratePage"
                placeholder="Search page (leave empty for recent articles feed)..."
                aria-label="Home Page"
              />
            </div>

            <div class="form-group">
              <label for="s-site-desc">Site Description</label>
              <textarea
                id="s-site-desc"
                v-model="siteDescription"
                rows="3"
                placeholder="Short tagline or description"
              />
            </div>

            <div class="actions">
              <W3Button type="submit" variant="primary" :disabled="saving">
                {{ saving ? "Saving…" : "Save Settings" }}
              </W3Button>
            </div>
          </form>
        </W3Card>

        <!-- Core Modules Card -->
        <W3Card v-if="activeTab === 'all' || activeTab === 'modules'" title="Core Modules">
          <p class="muted" style="margin-top: 0; margin-bottom: 1rem;">
            Enable or disable built-in modules. Modules configured in
            <code>newsdify.config.json</code> are locked and read-only.
          </p>

          <div v-if="moduleStore.error" class="alert alert-error">{{ moduleStore.error }}</div>
          <div v-if="moduleError" class="alert alert-error">{{ moduleError }}</div>
          <div v-if="moduleMessage" class="alert alert-success">{{ moduleMessage }}</div>

          <p v-if="moduleStore.loading && !moduleStore.initialized" class="muted">
            Loading core modules…
          </p>
          <p v-else-if="moduleStore.modules.length === 0" class="muted">
            No core modules registered.
          </p>

          <ul v-else class="module-list">
            <li v-for="mod in moduleStore.modules" :key="mod.id" class="module-item">
              <div class="module-info">
                <div class="module-title-row">
                  <strong>{{ mod.name }}</strong>
                  <span class="module-id">{{ mod.id }}</span>
                  <span class="module-version">v{{ mod.version }}</span>
                  <W3Badge :variant="mod.enabled ? 'success' : 'neutral'">
                    {{ mod.enabled ? "Enabled" : "Disabled" }}
                  </W3Badge>
                  <W3Badge variant="primary">{{ mod.source }}</W3Badge>
                </div>
                <p class="module-desc muted">{{ mod.description }}</p>
                <p v-if="mod.lockedByConfig" class="module-lock-note">
                  Managed by newsdify.config.json
                </p>
              </div>
              <label class="module-toggle">
                <input
                  type="checkbox"
                  style="width: auto;"
                  :checked="mod.enabled"
                  :disabled="mod.lockedByConfig || !isAdmin || togglingModuleId === mod.id"
                  :aria-label="`Toggle ${mod.name} module`"
                  @change="handleToggleModule(mod)"
                />
                <span>{{ mod.enabled ? "On" : "Off" }}</span>
              </label>
            </li>
          </ul>
        </W3Card>

        <!-- Languages Card -->
        <W3Card v-if="activeTab === 'all' || activeTab === 'languages'" title="Languages">
          <MultiLangSettingsPanel />
        </W3Card>

        <!-- Dynamic Module Settings Cards -->
        <template v-for="panel in moduleSettingsPanels" :key="`${panel.moduleId}-${panel.id}`">
          <W3Card
            v-if="activeTab === 'all' || activeTab === `${panel.moduleId}-${panel.id}`"
            :title="panel.title"
          >
            <component :is="panel.component" />
          </W3Card>
        </template>
      </div>
    </template>
  </section>
</template>

<style scoped>
.settings-grid-4 {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 1.25rem;
  align-items: start;
}

.settings-grid-4 > * {
  grid-column: span 12;
  min-width: 0;
  margin-bottom: 0;
}

@media (min-width: 768px) {
  .settings-grid-4 > * {
    grid-column: span 6;
  }
}

@media (min-width: 1200px) {
  .settings-grid-4 > * {
    grid-column: span 4;
  }
}

.module-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.module-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.9rem 1rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg);
}

.module-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.module-id,
.module-version {
  font-size: 0.8rem;
  color: var(--muted);
  font-family: monospace;
}

.module-desc {
  margin: 0.3rem 0 0;
  font-size: 13px;
}

.module-lock-note {
  margin: 0.35rem 0 0;
  font-size: 12px;
  color: var(--warn);
}

.module-toggle {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  white-space: nowrap;
  font-size: 13px;
  cursor: pointer;
}
</style>
