<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { ApiError } from "../../api";
import { authState } from "../../auth";
import {
  fetchSeoSettings,
  updateSeoSettings,
  type SeoGlobalSettings
} from "./api";

const isAdmin = computed(() => authState.user?.role === "admin");

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const saved = ref(false);

const form = reactive<SeoGlobalSettings>({
  titleSeparator: "|",
  titleTemplates: {
    home: "%%sitename%% %%sep%% %%tagline%%",
    article: "%%title%% %%sep%% %%sitename%%",
    page: "%%title%% %%sep%% %%sitename%%",
    term: "%%title%% %%page%% %%sep%% %%sitename%%"
  },
  defaultOgImage: "",
  defaultRobots: {
    noindex: false,
    nofollow: false
  },
  robotsTxt: "",
  identity: {
    type: "Organization",
    name: "",
    logoUrl: "",
    url: ""
  }
});

function applySettings(settings: SeoGlobalSettings): void {
  form.titleSeparator = settings.titleSeparator ?? "|";
  form.titleTemplates = {
    home: settings.titleTemplates?.home ?? "%%sitename%% %%sep%% %%tagline%%",
    article: settings.titleTemplates?.article ?? "%%title%% %%sep%% %%sitename%%",
    page: settings.titleTemplates?.page ?? "%%title%% %%sep%% %%sitename%%",
    term: settings.titleTemplates?.term ?? "%%title%% %%page%% %%sep%% %%sitename%%"
  };
  form.defaultOgImage = settings.defaultOgImage ?? "";
  form.defaultRobots = {
    noindex: settings.defaultRobots?.noindex === true,
    nofollow: settings.defaultRobots?.nofollow === true
  };
  form.robotsTxt = settings.robotsTxt ?? "";
  form.identity = {
    type: settings.identity?.type === "Person" ? "Person" : "Organization",
    name: settings.identity?.name ?? "",
    logoUrl: settings.identity?.logoUrl ?? "",
    url: settings.identity?.url ?? ""
  };
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    const settings = await fetchSeoSettings();
    applySettings(settings);
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load SEO settings";
  } finally {
    loading.value = false;
  }
}

async function save(): Promise<void> {
  if (!isAdmin.value) return;
  saving.value = true;
  error.value = null;
  saved.value = false;
  try {
    const payload: SeoGlobalSettings = {
      titleSeparator: form.titleSeparator.trim() || "|",
      titleTemplates: {
        home: form.titleTemplates.home.trim(),
        article: form.titleTemplates.article.trim(),
        page: form.titleTemplates.page.trim(),
        term: form.titleTemplates.term.trim()
      },
      defaultOgImage: form.defaultOgImage?.trim() || undefined,
      defaultRobots: {
        noindex: form.defaultRobots.noindex,
        nofollow: form.defaultRobots.nofollow
      },
      robotsTxt: form.robotsTxt,
      identity: {
        type: form.identity.type,
        name: form.identity.name.trim(),
        logoUrl: form.identity.logoUrl?.trim() || undefined,
        url: form.identity.url?.trim() || undefined
      }
    };
    const updated = await updateSeoSettings(payload);
    applySettings(updated);
    saved.value = true;
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to save SEO settings";
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="card seo-settings-panel">
    <div class="section-header">
      <div>
        <h2>Global SEO Settings</h2>
        <p class="muted">
          Configure site-wide title templates, default social image, indexing rules,
          <code>robots.txt</code>, and structured data identity.
        </p>
      </div>
      <span v-if="!isAdmin" class="badge">Read-only (admin required to save)</span>
    </div>

    <div v-if="loading" class="muted">Loading SEO settings…</div>
    <template v-else>
      <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
      <div v-if="saved" class="alert alert-success" role="status">
        SEO settings saved successfully.
      </div>

      <form class="form-grid" @submit.prevent="save">
        <div class="form-row">
          <label for="seo-title-separator">Title Separator</label>
          <input
            id="seo-title-separator"
            v-model="form.titleSeparator"
            type="text"
            maxlength="8"
            placeholder="|"
            :disabled="!isAdmin || saving"
          />
          <small class="muted">Used wherever <code>%%sep%%</code> appears in title templates.</small>
        </div>

        <fieldset class="fieldset" :disabled="!isAdmin || saving">
          <legend>Title Templates</legend>
          <p class="muted small">
            Available tokens:
            <code>%%title%%</code>, <code>%%sep%%</code>, <code>%%sitename%%</code>,
            <code>%%tagline%%</code>, <code>%%page%%</code>
          </p>

          <div class="form-row">
            <label for="seo-tpl-home">Homepage</label>
            <input id="seo-tpl-home" v-model="form.titleTemplates.home" type="text" />
          </div>
          <div class="form-row">
            <label for="seo-tpl-article">Article</label>
            <input id="seo-tpl-article" v-model="form.titleTemplates.article" type="text" />
          </div>
          <div class="form-row">
            <label for="seo-tpl-page">Page</label>
            <input id="seo-tpl-page" v-model="form.titleTemplates.page" type="text" />
          </div>
          <div class="form-row">
            <label for="seo-tpl-term">Term / Archive</label>
            <input id="seo-tpl-term" v-model="form.titleTemplates.term" type="text" />
          </div>
        </fieldset>

        <div class="form-row">
          <label for="seo-default-og-image">Default OpenGraph Image URL</label>
          <input
            id="seo-default-og-image"
            v-model="form.defaultOgImage"
            type="url"
            placeholder="https://example.com/default-og.png"
            :disabled="!isAdmin || saving"
          />
        </div>

        <fieldset class="fieldset" :disabled="!isAdmin || saving">
          <legend>Default Robots Directives</legend>
          <label class="checkbox-row">
            <input v-model="form.defaultRobots.noindex" type="checkbox" />
            <span>noindex (discourage search engines from indexing by default)</span>
          </label>
          <label class="checkbox-row">
            <input v-model="form.defaultRobots.nofollow" type="checkbox" />
            <span>nofollow (discourage following links by default)</span>
          </label>
        </fieldset>

        <fieldset class="fieldset" :disabled="!isAdmin || saving">
          <legend>Structured Data Identity (JSON-LD)</legend>
          <div class="form-row">
            <label for="seo-identity-type">Type</label>
            <select id="seo-identity-type" v-model="form.identity.type">
              <option value="Organization">Organization</option>
              <option value="Person">Person</option>
            </select>
          </div>
          <div class="form-row">
            <label for="seo-identity-name">Name</label>
            <input
              id="seo-identity-name"
              v-model="form.identity.name"
              type="text"
              placeholder="Acme Publishing"
            />
          </div>
          <div class="form-row">
            <label for="seo-identity-logo">Logo URL</label>
            <input
              id="seo-identity-logo"
              v-model="form.identity.logoUrl"
              type="url"
              placeholder="https://example.com/logo.png"
            />
          </div>
          <div class="form-row">
            <label for="seo-identity-url">Website URL</label>
            <input
              id="seo-identity-url"
              v-model="form.identity.url"
              type="url"
              placeholder="https://example.com"
            />
          </div>
        </fieldset>

        <div class="form-row">
          <label for="seo-robots-txt">robots.txt</label>
          <textarea
            id="seo-robots-txt"
            v-model="form.robotsTxt"
            rows="6"
            class="code-textarea"
            :disabled="!isAdmin || saving"
          />
          <small class="muted">
            Static <code>site/public/robots.txt</code> always takes precedence if present.
          </small>
        </div>

        <div v-if="isAdmin" class="form-actions">
          <button type="submit" class="btn btn-primary" :disabled="saving">
            {{ saving ? "Saving…" : "Save SEO Settings" }}
          </button>
        </div>
      </form>
    </template>
  </section>
</template>

<style scoped>
.section-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 1rem;
}

.form-grid {
  display: grid;
  gap: 1rem;
}

.fieldset {
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: 6px;
  padding: 1rem;
  display: grid;
  gap: 0.75rem;
}

.fieldset legend {
  font-weight: 600;
  padding: 0 0.35rem;
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 400;
}

.code-textarea {
  font-family: monospace;
  width: 100%;
}

.alert {
  padding: 0.75rem 1rem;
  border-radius: 6px;
  margin-bottom: 1rem;
}

.alert-error {
  background: #fef2f2;
  color: #991b1b;
  border: 1px solid #fecaca;
}

.alert-success {
  background: #f0fdf4;
  color: #166534;
  border: 1px solid #bbf7d0;
}

.badge {
  font-size: 0.75rem;
  padding: 0.25rem 0.6rem;
  border-radius: 999px;
  background: #f1f5f9;
  color: #475569;
  white-space: nowrap;
}

.small {
  font-size: 0.85rem;
}
</style>
