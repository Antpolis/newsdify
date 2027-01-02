<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch, ApiError } from "../api";
import { isAdminOrEditor } from "../auth";
import AsyncEntityPicker, { type EntityPickerItem } from "../components/AsyncEntityPicker.vue";
import { W3Card } from "../components/w3";

interface MediaTermSummary {
  id: string;
  taxonomy: string;
  slug: string;
  name: string;
}

interface MediaItem {
  id: string;
  path: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  alt: string;
  createdAt?: string;
  updatedAt?: string;
  termIds?: string[];
  terms?: MediaTermSummary[];
}

interface TermItem {
  id: string;
  name: string;
  taxonomy: string;
}

const props = defineProps<{
  mediaIdProp?: string;
  modal?: boolean;
}>();

const emit = defineEmits<{
  (e: "close"): void;
  (e: "updated", item: MediaItem): void;
  (e: "deleted", id: string): void;
}>();

const route = useRoute();
const router = useRouter();
const mediaId = computed(() => props.mediaIdProp ?? String(route.params.id ?? ""));
const canMutate = computed(() => isAdminOrEditor());

const item = ref<MediaItem | null>(null);
const loading = ref(false);
const saving = ref(false);
const deleting = ref(false);
const copied = ref(false);
const error = ref("");
const success = ref("");

const alt = ref("");
const termIds = ref<string[]>([]);

const fileName = computed(() => {
  if (!item.value?.path) return "";
  const parts = item.value.path.split("/");
  return parts[parts.length - 1] || item.value.path;
});

const fullLocation = computed(() => {
  if (!item.value?.url) return "";
  if (typeof window !== "undefined" && item.value.url.startsWith("/")) {
    return `${window.location.origin}${item.value.url}`;
  }
  return item.value.url;
});

const initialTermItems = computed<EntityPickerItem[]>(() =>
  (item.value?.terms ?? []).map((t) => ({
    id: t.id,
    label: t.name,
    sublabel: t.taxonomy
  }))
);

function isImage(mime: string): boolean {
  return mime.startsWith("image/");
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(value?: string): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

async function fetchTerms(q: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams({ perPage: "20" });
  if (q) params.set("q", q);
  const res = await apiFetch<{ items: TermItem[] }>(`/api/admin/terms?${params.toString()}`);
  return (res.items ?? []).map((t) => ({
    id: t.id,
    label: t.name,
    sublabel: t.taxonomy
  }));
}

async function hydrateTerm(id: string): Promise<EntityPickerItem | null> {
  try {
    const t = await apiFetch<TermItem>(`/api/admin/terms/${id}`);
    return { id: t.id, label: t.name, sublabel: t.taxonomy };
  } catch {
    return null;
  }
}

async function loadMedia() {
  if (!mediaId.value) return;
  loading.value = true;
  error.value = "";
  try {
    const res = await apiFetch<{ item: MediaItem }>(
      `/api/admin/media/${encodeURIComponent(mediaId.value)}`
    );
    item.value = res.item;
    alt.value = res.item.alt ?? "";
    termIds.value = [...(res.item.termIds ?? [])];
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load media item";
  } finally {
    loading.value = false;
  }
}

async function handleSave() {
  if (!canMutate.value || !item.value) return;
  saving.value = true;
  error.value = "";
  success.value = "";
  try {
    await apiFetch(`/api/admin/media/${encodeURIComponent(item.value.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ alt: alt.value })
    });
    const termsRes = await apiFetch<{ item?: MediaItem }>(
      `/api/admin/media/${encodeURIComponent(item.value.id)}/terms`,
      {
        method: "PUT",
        body: JSON.stringify({ termIds: termIds.value })
      }
    );
    success.value = "Media details saved.";
    if (termsRes?.item) {
      item.value = termsRes.item;
      alt.value = termsRes.item.alt ?? "";
      termIds.value = [...(termsRes.item.termIds ?? [])];
      emit("updated", termsRes.item);
    } else {
      await loadMedia();
      if (item.value) emit("updated", item.value);
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to save media details";
  } finally {
    saving.value = false;
  }
}

async function handleDelete() {
  if (!canMutate.value || !item.value) return;
  if (!window.confirm(`Delete media "${item.value.alt || fileName.value}"?`)) return;
  deleting.value = true;
  error.value = "";
  try {
    await apiFetch(`/api/admin/media/${encodeURIComponent(item.value.id)}`, {
      method: "DELETE"
    });
    if (props.modal) {
      emit("deleted", item.value.id);
      emit("close");
    } else {
      router.push("/media");
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && err.code === "MEDIA_IN_USE") {
      error.value =
        "Cannot delete: this media item is currently referenced by content (MEDIA_IN_USE).";
    } else {
      error.value = err instanceof ApiError ? err.message : "Failed to delete media";
    }
  } finally {
    deleting.value = false;
  }
}

async function copyLocation() {
  if (!fullLocation.value || typeof navigator === "undefined" || !navigator.clipboard) return;
  try {
    await navigator.clipboard.writeText(fullLocation.value);
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, 1800);
  } catch {
    // ignore clipboard errors
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (props.modal && event.key === "Escape") {
    emit("close");
  }
}

watch(mediaId, () => {
  success.value = "";
  error.value = "";
  loadMedia();
});

onMounted(() => {
  loadMedia();
  if (props.modal && typeof window !== "undefined") {
    window.addEventListener("keydown", handleKeydown);
  }
});

onUnmounted(() => {
  if (typeof window !== "undefined") {
    window.removeEventListener("keydown", handleKeydown);
  }
});
</script>

<template>
  <div
    :class="modal ? 'media-modal-backdrop' : 'media-edit-page'"
    :role="modal ? 'dialog' : undefined"
    :aria-modal="modal ? 'true' : undefined"
    :aria-label="modal ? 'Edit Media' : undefined"
    @click.self="modal && emit('close')"
  >
    <div :class="modal ? 'media-modal-container' : ''">
      <div class="media-edit-topbar">
        <h1>Edit Media</h1>
        <button
          v-if="modal"
          type="button"
          class="media-modal-close"
          aria-label="Close"
          title="Close"
          @click="emit('close')"
        >
          ✕
        </button>
        <router-link v-else to="/media" class="btn">Back to Media Library</router-link>
      </div>

      <div :class="modal ? 'media-modal-body' : ''">
        <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
        <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>

    <div v-if="loading" class="muted">Loading media...</div>
    <div v-else-if="!item" class="muted">Media item not found.</div>

    <!-- W3CRM content-add.html 2-column layout (Left 8/12 Image, Right 4/12 Details & Form) -->
    <div v-else class="w3-content-add-grid">
      <!-- Left Column: Image / File Preview -->
      <div class="w3-content-add-left">
        <W3Card title="Preview">
          <div class="media-preview-stage">
            <img
              v-if="isImage(item.mimeType)"
              :src="item.url"
              :alt="alt || fileName"
              class="media-edit-image"
            />
            <div v-else class="media-edit-file-box">
              <div class="media-edit-file-mime">{{ item.mimeType }}</div>
              <div class="media-edit-file-name">{{ fileName }}</div>
              <a :href="item.url" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">
                Open File
              </a>
            </div>
          </div>
        </W3Card>
      </div>

      <!-- Right Column: Media Details + Update Form -->
      <div class="w3-content-add-right">
        <W3Card title="Media Details" collapsible>
          <form @submit.prevent="handleSave">
            <div class="form-group">
              <label for="media-alt">Alt Text / Description</label>
              <textarea
                id="media-alt"
                v-model="alt"
                rows="4"
                :disabled="!canMutate"
                placeholder="Describe this media item for accessibility and SEO..."
              />
            </div>

            <div class="form-group">
              <label for="media-terms">Terms</label>
              <AsyncEntityPicker
                v-model:model-values="termIds"
                input-id="media-terms"
                multiple
                :disabled="!canMutate"
                :fetch-items="fetchTerms"
                :hydrate-item="hydrateTerm"
                :initial-items="initialTermItems"
                placeholder="Search categories or tags..."
                aria-label="Media terms"
              />
            </div>

            <div v-if="canMutate" class="media-form-actions">
              <button type="submit" class="btn btn-primary" :disabled="saving">
                {{ saving ? "Saving..." : "Update Media" }}
              </button>
              <button
                type="button"
                class="btn btn-danger"
                :disabled="deleting"
                @click="handleDelete"
              >
                {{ deleting ? "Deleting..." : "Delete" }}
              </button>
            </div>
          </form>
        </W3Card>

        <W3Card title="File Information" collapsible>
          <dl class="media-info-list">
            <div class="media-info-row">
              <dt>File Name</dt>
              <dd class="media-info-mono">{{ fileName }}</dd>
            </div>
            <div class="media-info-row">
              <dt>Location</dt>
              <dd>
                <div class="media-location-box">
                  <input
                    type="text"
                    :value="fullLocation"
                    readonly
                    aria-label="File URL"
                    class="media-location-input"
                  />
                  <button type="button" class="btn btn-sm" @click="copyLocation">
                    {{ copied ? "Copied" : "Copy" }}
                  </button>
                </div>
                <div class="media-storage-path">{{ item.path }}</div>
              </dd>
            </div>
            <div class="media-info-row">
              <dt>File Type</dt>
              <dd>{{ item.mimeType }}</dd>
            </div>
            <div class="media-info-row">
              <dt>File Size</dt>
              <dd>{{ formatSize(item.sizeBytes) }}</dd>
            </div>
            <div v-if="item.width && item.height" class="media-info-row">
              <dt>Dimensions</dt>
              <dd>{{ item.width }} × {{ item.height }} px</dd>
            </div>
            <div class="media-info-row">
              <dt>Updated</dt>
              <dd>{{ formatDate(item.updatedAt || item.createdAt) }}</dd>
            </div>
          </dl>
        </W3Card>
      </div>
    </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.media-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1050;
  background: rgba(15, 23, 42, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
}

.media-modal-container {
  width: min(1240px, 100%);
  max-height: calc(100vh - 3rem);
  background: #f5f6fa;
  border-radius: 12px;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.media-edit-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1rem;
}

.media-modal-container .media-edit-topbar {
  margin-bottom: 0;
  padding: 0.9rem 1.25rem;
  background: #fff;
  border-bottom: 1px solid #e6e6e6;
}

.media-edit-topbar h1 {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 600;
}

.media-modal-close {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  background: #fff;
  color: #475569;
  font-size: 1rem;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.media-modal-close:hover {
  background: #f1f5f9;
  color: #0f172a;
}

.media-modal-body {
  padding: 1.25rem;
  overflow-y: auto;
}
.w3-content-add-grid {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr);
  gap: 1.25rem;
  align-items: start;
}

.media-preview-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 360px;
  padding: 1rem;
  background: #f8fafc;
  border: 1px solid #e6e6e6;
  border-radius: 8px;
}

.media-edit-image {
  max-width: 100%;
  max-height: 70vh;
  object-fit: contain;
  border-radius: 4px;
}

.media-edit-file-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  text-align: center;
}

.media-edit-file-mime {
  font-size: 0.8rem;
  font-weight: 600;
  color: #64748b;
  text-transform: uppercase;
}

.media-edit-file-name {
  font-size: 1rem;
  font-weight: 600;
  color: #1e293b;
  word-break: break-all;
}

.media-form-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-top: 1rem;
}

.media-info-list {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.media-info-row {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding-bottom: 0.6rem;
  border-bottom: 1px solid #f1f5f9;
}

.media-info-row:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.media-info-row dt {
  font-size: 0.75rem;
  font-weight: 600;
  color: #64748b;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.media-info-row dd {
  margin: 0;
  font-size: 0.875rem;
  color: #1e293b;
  word-break: break-word;
}

.media-info-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.82rem;
}

.media-location-box {
  display: flex;
  gap: 0.4rem;
  align-items: center;
}

.media-location-input {
  flex: 1;
  min-width: 0;
  font-size: 0.8rem;
  background: #f8fafc;
}

.media-storage-path {
  margin-top: 0.3rem;
  font-size: 0.75rem;
  color: #64748b;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

@media (max-width: 960px) {
  .w3-content-add-grid {
    grid-template-columns: 1fr;
  }
}
</style>
