<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { apiFetch, ApiError } from "../../api";

const props = withDefaults(
  defineProps<{
    entityKind: "content" | "term";
    entityId?: string;
    fallbackTitle?: string;
    fallbackSlug?: string;
    readOnly?: boolean;
  }>(),
  {
    entityId: "",
    fallbackTitle: "",
    fallbackSlug: "",
    readOnly: false
  }
);

interface SeoEntityForm {
  title: string;
  description: string;
  canonicalUrl: string;
  noindex: boolean;
  nofollow: boolean;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  twitterCard: "" | "summary" | "summary_large_image";
  twitterTitle: string;
  twitterDescription: string;
  twitterImage: string;
  focusKeyword: string;
}

interface SeoEntityPayload {
  title?: string;
  description?: string;
  canonicalUrl?: string;
  robots?: { noindex?: boolean; nofollow?: boolean };
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  twitterCard?: "summary" | "summary_large_image";
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
  focusKeyword?: string;
}

const form = reactive<SeoEntityForm>({
  title: "",
  description: "",
  canonicalUrl: "",
  noindex: false,
  nofollow: false,
  ogTitle: "",
  ogDescription: "",
  ogImage: "",
  twitterCard: "",
  twitterTitle: "",
  twitterDescription: "",
  twitterImage: "",
  focusKeyword: ""
});

const loading = ref(false);
const saving = ref(false);
const error = ref("");
const success = ref("");

const hasEntityId = computed(() => Boolean(props.entityId && props.entityId.trim()));
const endpoint = computed(
  () => `/api/admin/modules/seo/${props.entityKind}/${encodeURIComponent(props.entityId)}`
);

const previewTitle = computed(() => {
  const value = form.title.trim() || props.fallbackTitle.trim() || "Untitled";
  return value.length > 60 ? `${value.slice(0, 57)}...` : value;
});

const previewUrl = computed(() => {
  if (form.canonicalUrl.trim()) return form.canonicalUrl.trim();
  const origin = typeof window !== "undefined" ? window.location.origin : "https://example.com";
  const slug = props.fallbackSlug.trim();
  return slug ? `${origin}/${slug}` : origin;
});

const previewDescription = computed(() => {
  const value = form.description.trim() || "Add a meta description to preview how this page appears in search results.";
  return value.length > 160 ? `${value.slice(0, 157)}...` : value;
});

const titleLength = computed(() => form.title.trim().length);
const descriptionLength = computed(() => form.description.trim().length);

interface SeoCheck {
  id: string;
  status: "ok" | "warn";
  label: string;
}

const checks = computed<SeoCheck[]>(() => {
  const list: SeoCheck[] = [];

  if (titleLength.value >= 30 && titleLength.value <= 60) {
    list.push({ id: "title-len", status: "ok", label: `SEO title length is good (${titleLength.value}/60 chars)` });
  } else {
    list.push({
      id: "title-len",
      status: "warn",
      label: `SEO title should be 30–60 characters (currently ${titleLength.value})`
    });
  }

  if (descriptionLength.value >= 120 && descriptionLength.value <= 160) {
    list.push({
      id: "desc-len",
      status: "ok",
      label: `Meta description length is good (${descriptionLength.value}/160 chars)`
    });
  } else {
    list.push({
      id: "desc-len",
      status: "warn",
      label: `Meta description should be 120–160 characters (currently ${descriptionLength.value})`
    });
  }

  const kw = form.focusKeyword.trim().toLowerCase();
  if (kw) {
    const inTitle = (form.title.trim() || props.fallbackTitle.trim()).toLowerCase().includes(kw);
    const inDesc = form.description.trim().toLowerCase().includes(kw);
    list.push({
      id: "kw-title",
      status: inTitle ? "ok" : "warn",
      label: inTitle
        ? "Focus keyword appears in the SEO title"
        : "Focus keyword not found in the SEO title"
    });
    list.push({
      id: "kw-desc",
      status: inDesc ? "ok" : "warn",
      label: inDesc
        ? "Focus keyword appears in the meta description"
        : "Focus keyword not found in the meta description"
    });
  }

  return list;
});

function resetForm() {
  form.title = "";
  form.description = "";
  form.canonicalUrl = "";
  form.noindex = false;
  form.nofollow = false;
  form.ogTitle = "";
  form.ogDescription = "";
  form.ogImage = "";
  form.twitterCard = "";
  form.twitterTitle = "";
  form.twitterDescription = "";
  form.twitterImage = "";
  form.focusKeyword = "";
}

function applySeoData(seo: SeoEntityPayload | undefined) {
  resetForm();
  if (!seo) return;
  form.title = seo.title ?? "";
  form.description = seo.description ?? "";
  form.canonicalUrl = seo.canonicalUrl ?? "";
  form.noindex = Boolean(seo.robots?.noindex);
  form.nofollow = Boolean(seo.robots?.nofollow);
  form.ogTitle = seo.ogTitle ?? "";
  form.ogDescription = seo.ogDescription ?? "";
  form.ogImage = seo.ogImage ?? "";
  form.twitterCard = seo.twitterCard ?? "";
  form.twitterTitle = seo.twitterTitle ?? "";
  form.twitterDescription = seo.twitterDescription ?? "";
  form.twitterImage = seo.twitterImage ?? "";
  form.focusKeyword = seo.focusKeyword ?? "";
}

async function loadSeo() {
  if (!hasEntityId.value) {
    resetForm();
    error.value = "";
    success.value = "";
    return;
  }

  loading.value = true;
  error.value = "";
  success.value = "";
  try {
    const res = await apiFetch<{ seo?: SeoEntityPayload }>(endpoint.value);
    applySeoData(res.seo);
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load SEO metadata";
  } finally {
    loading.value = false;
  }
}

async function saveSeo() {
  if (!hasEntityId.value || props.readOnly) return;

  saving.value = true;
  error.value = "";
  success.value = "";
  try {
    const payload: SeoEntityPayload = {
      title: form.title,
      description: form.description,
      canonicalUrl: form.canonicalUrl,
      robots: { noindex: form.noindex, nofollow: form.nofollow },
      ogTitle: form.ogTitle,
      ogDescription: form.ogDescription,
      ogImage: form.ogImage,
      twitterTitle: form.twitterTitle,
      twitterDescription: form.twitterDescription,
      twitterImage: form.twitterImage,
      focusKeyword: form.focusKeyword
    };
    if (form.twitterCard) {
      payload.twitterCard = form.twitterCard;
    }

    const res = await apiFetch<{ seo?: SeoEntityPayload }>(endpoint.value, {
      method: "PUT",
      body: JSON.stringify(payload)
    });
    applySeoData(res.seo);
    success.value = "SEO metadata saved";
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to save SEO metadata";
  } finally {
    saving.value = false;
  }
}

watch(
  () => [props.entityKind, props.entityId],
  () => {
    void loadSeo();
  },
  { immediate: true }
);
</script>

<template>
  <div class="seo-panel">
    <p v-if="!hasEntityId" class="muted">
      Save this item first to configure SEO metadata.
    </p>

    <template v-else>
      <div v-if="error" class="alert alert-error">{{ error }}</div>
      <div v-if="success" class="alert alert-success">{{ success }}</div>
      <p v-if="loading" class="muted">Loading SEO metadata...</p>

      <div v-else class="seo-panel-body">
        <div class="serp-preview">
          <div class="serp-url">{{ previewUrl }}</div>
          <div class="serp-title">{{ previewTitle }}</div>
          <div class="serp-desc">{{ previewDescription }}</div>
        </div>

        <div class="seo-checks">
          <div
            v-for="check in checks"
            :key="check.id"
            class="seo-check"
            :class="check.status === 'ok' ? 'is-ok' : 'is-warn'"
          >
            {{ check.status === "ok" ? "✓" : "!" }} {{ check.label }}
          </div>
        </div>

        <div class="seo-grid">
          <div class="seo-field">
            <label :for="`seo-kw-${entityKind}`">Focus Keyword</label>
            <input
              :id="`seo-kw-${entityKind}`"
              v-model="form.focusKeyword"
              type="text"
              :disabled="readOnly"
              placeholder="e.g. semantic cms"
            />
          </div>

          <div class="seo-field">
            <label :for="`seo-canonical-${entityKind}`">Canonical URL</label>
            <input
              :id="`seo-canonical-${entityKind}`"
              v-model="form.canonicalUrl"
              type="text"
              :disabled="readOnly"
              placeholder="https://example.com/path or /path"
            />
          </div>
        </div>

        <div class="seo-field">
          <label :for="`seo-title-${entityKind}`">
            SEO Title <span class="muted">({{ titleLength }}/60)</span>
          </label>
          <input
            :id="`seo-title-${entityKind}`"
            v-model="form.title"
            type="text"
            :disabled="readOnly"
            :placeholder="fallbackTitle || 'Custom search title'"
          />
        </div>

        <div class="seo-field">
          <label :for="`seo-desc-${entityKind}`">
            Meta Description <span class="muted">({{ descriptionLength }}/160)</span>
          </label>
          <textarea
            :id="`seo-desc-${entityKind}`"
            v-model="form.description"
            rows="2"
            :disabled="readOnly"
            placeholder="Concise summary for search results"
          />
        </div>

        <div class="seo-robots">
          <label class="seo-checkbox">
            <input v-model="form.noindex" type="checkbox" :disabled="readOnly" />
            noindex
          </label>
          <label class="seo-checkbox">
            <input v-model="form.nofollow" type="checkbox" :disabled="readOnly" />
            nofollow
          </label>
        </div>

        <details class="seo-social">
          <summary>Social Overrides (Open Graph &amp; Twitter)</summary>
          <div class="seo-social-body">
            <div class="seo-grid">
              <div class="seo-field">
                <label :for="`seo-og-title-${entityKind}`">OG Title</label>
                <input :id="`seo-og-title-${entityKind}`" v-model="form.ogTitle" type="text" :disabled="readOnly" />
              </div>
              <div class="seo-field">
                <label :for="`seo-og-image-${entityKind}`">OG Image URL</label>
                <input :id="`seo-og-image-${entityKind}`" v-model="form.ogImage" type="text" :disabled="readOnly" />
              </div>
            </div>
            <div class="seo-field">
              <label :for="`seo-og-desc-${entityKind}`">OG Description</label>
              <textarea :id="`seo-og-desc-${entityKind}`" v-model="form.ogDescription" rows="2" :disabled="readOnly" />
            </div>

            <div class="seo-grid">
              <div class="seo-field">
                <label :for="`seo-tw-card-${entityKind}`">Twitter Card</label>
                <select :id="`seo-tw-card-${entityKind}`" v-model="form.twitterCard" :disabled="readOnly">
                  <option value="">Default</option>
                  <option value="summary">summary</option>
                  <option value="summary_large_image">summary_large_image</option>
                </select>
              </div>
              <div class="seo-field">
                <label :for="`seo-tw-image-${entityKind}`">Twitter Image URL</label>
                <input :id="`seo-tw-image-${entityKind}`" v-model="form.twitterImage" type="text" :disabled="readOnly" />
              </div>
            </div>
            <div class="seo-grid">
              <div class="seo-field">
                <label :for="`seo-tw-title-${entityKind}`">Twitter Title</label>
                <input :id="`seo-tw-title-${entityKind}`" v-model="form.twitterTitle" type="text" :disabled="readOnly" />
              </div>
              <div class="seo-field">
                <label :for="`seo-tw-desc-${entityKind}`">Twitter Description</label>
                <input :id="`seo-tw-desc-${entityKind}`" v-model="form.twitterDescription" type="text" :disabled="readOnly" />
              </div>
            </div>
          </div>
        </details>

        <div v-if="!readOnly" class="seo-actions">
          <button type="button" class="btn btn-secondary" :disabled="saving" @click="saveSeo">
            {{ saving ? "Saving SEO..." : "Save SEO Metadata" }}
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.seo-panel {
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 0.9rem;
  background: #f8fafc;
}
.seo-panel-body {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.serp-preview {
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 0.75rem;
}
.serp-url {
  font-size: 0.75rem;
  color: #4d5156;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.serp-title {
  font-size: 1rem;
  color: #1a0dab;
  margin: 0.15rem 0;
}
.serp-desc {
  font-size: 0.85rem;
  color: #4d5156;
  line-height: 1.4;
}
.seo-checks {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.82rem;
}
.seo-check.is-ok {
  color: #15803d;
}
.seo-check.is-warn {
  color: #b45309;
}
.seo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 0.65rem;
}
.seo-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.seo-robots {
  display: flex;
  gap: 1rem;
}
.seo-checkbox {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-weight: 400;
}
.seo-social summary {
  cursor: pointer;
  font-weight: 600;
  font-size: 0.88rem;
}
.seo-social-body {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  margin-top: 0.6rem;
}
.seo-actions {
  display: flex;
  justify-content: flex-start;
}
</style>
