<script setup lang="ts">
import { onMounted, ref } from "vue";
import { apiFetch, ApiError } from "../api";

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
const pages = ref<PageSummary[]>([]);

async function loadData() {
  loading.value = true;
  error.value = null;
  try {
    const [settings, contentsRes] = await Promise.all([
      apiFetch<SiteSettings>("/api/admin/settings"),
      apiFetch<{ contents?: PageSummary[]; items?: PageSummary[] }>(
        "/api/admin/contents?type=page&limit=100"
      )
    ]);
    siteName.value = settings.siteName ?? "";
    siteDescription.value = settings.siteDescription ?? "";
    homePageId.value = settings.homePageId ?? "";
    pages.value = contentsRes.contents ?? contentsRes.items ?? [];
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
    <div class="page-header">
      <h1>Site Settings</h1>
    </div>

    <p v-if="loading" class="muted">Loading settings…</p>

    <form v-else class="card settings-form" @submit.prevent="handleSave">
      <div v-if="error" class="alert alert-error">{{ error }}</div>
      <div v-if="message" class="alert alert-success">{{ message }}</div>

      <label class="field">
        <span>Site Name</span>
        <input v-model="siteName" type="text" placeholder="My Publication" />
      </label>

      <label class="field">
        <span>Site Description</span>
        <textarea v-model="siteDescription" rows="3" placeholder="Short tagline or description" />
      </label>

      <label class="field">
        <span>Home Page</span>
        <select v-model="homePageId">
          <option value="">Default (recent articles feed)</option>
          <option v-for="page in pages" :key="page.id" :value="page.id">
            {{ page.title }} ({{ page.status }})
          </option>
        </select>
      </label>

      <div class="actions">
        <button type="submit" class="btn btn-primary" :disabled="saving">
          {{ saving ? "Saving…" : "Save Settings" }}
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.settings-form {
  max-width: 640px;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.alert {
  padding: 0.625rem 0.875rem;
  border-radius: 6px;
  font-size: 0.9rem;
}

.alert-error {
  background: #fee2e2;
  color: #991b1b;
}

.alert-success {
  background: #dcfce7;
  color: #166534;
}
</style>
