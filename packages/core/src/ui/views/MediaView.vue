<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch, ApiError } from "../api";
import { isAdminOrEditor } from "../auth";
import AsyncEntityPicker, { type EntityPickerItem } from "../components/AsyncEntityPicker.vue";
import PaginationBar from "../components/PaginationBar.vue";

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
  updatedAt?: string;
  termIds?: string[];
  terms?: MediaTermSummary[];
}

interface TermItem {
  id: string;
  name: string;
  taxonomy: string;
}

interface PaginationMeta {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

const VALID_PER_PAGE = [25, 50, 100];

function parsePositiveInt(value: unknown, fallback: number): number {
  const num = typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(num) && num > 0 ? num : fallback;
}

function parsePerPage(value: unknown): number {
  const parsed = parsePositiveInt(value, 25);
  return VALID_PER_PAGE.includes(parsed) ? parsed : 25;
}

function formatDate(value?: string): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString();
}

const route = useRoute();
const router = useRouter();
const items = ref<MediaItem[]>([]);
const query = ref(typeof route.query.q === "string" ? route.query.q : "");
const pagination = ref<PaginationMeta>({
  page: parsePositiveInt(route.query.page, 1),
  perPage: parsePerPage(route.query.perPage),
  total: 0,
  totalPages: 1
});
const loading = ref(false);
const uploading = ref(false);
const error = ref("");
const success = ref("");
const syncingRoute = ref(false);

const selectedFile = ref<File | null>(null);
const uploadAlt = ref("");
const uploadTermIds = ref<string[]>([]);
const altDrafts = ref<Record<string, string>>({});
const termDrafts = ref<Record<string, string[]>>({});

const canMutate = computed(() => isAdminOrEditor());

function toTermPickerItems(terms?: MediaTermSummary[]): EntityPickerItem[] {
  return (terms ?? []).map((t) => ({
    id: t.id,
    label: t.name,
    sublabel: t.taxonomy
  }));
}

async function fetchTerms(q: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams();
  params.set("perPage", "20");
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

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isImage(mime: string): boolean {
  return mime.startsWith("image/");
}

function buildRouteQuery(): Record<string, string> {
  const nextQuery: Record<string, string> = {
    page: String(pagination.value.page),
    perPage: String(pagination.value.perPage)
  };
  if (query.value.trim()) nextQuery.q = query.value.trim();
  return nextQuery;
}

async function loadData() {
  loading.value = true;
  error.value = "";
  try {
    const params = new URLSearchParams();
    if (query.value.trim()) params.set("q", query.value.trim());
    params.set("page", String(pagination.value.page));
    params.set("perPage", String(pagination.value.perPage));

    const mediaData = await apiFetch<{ items: MediaItem[]; pagination: PaginationMeta }>(
      `/api/admin/media?${params.toString()}`
    );
    items.value = mediaData.items ?? [];
    if (mediaData.pagination) {
      pagination.value = mediaData.pagination;
    }
    for (const item of items.value) {
      altDrafts.value[item.id] = item.alt ?? "";
      termDrafts.value[item.id] = [...(item.termIds ?? [])];
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load media";
  } finally {
    loading.value = false;
  }
}

async function syncRouteAndLoad(resetPage = false) {
  if (resetPage) {
    pagination.value.page = 1;
  }
  syncingRoute.value = true;
  try {
    await router.replace({ path: "/media", query: buildRouteQuery() });
  } finally {
    syncingRoute.value = false;
  }
  await loadData();
}

function onPageChange(nextPage: number) {
  pagination.value.page = nextPage;
  syncRouteAndLoad(false);
}

function onPerPageChange(nextPerPage: number) {
  pagination.value.perPage = nextPerPage;
  syncRouteAndLoad(true);
}

watch(
  () => route.query,
  (nextQuery) => {
    if (syncingRoute.value) return;
    const nextQ = typeof nextQuery.q === "string" ? nextQuery.q : "";
    const nextPage = parsePositiveInt(nextQuery.page, 1);
    const nextPerPage = parsePerPage(nextQuery.perPage);

    const filterChanged = nextQ !== query.value;
    const pageChanged =
      nextPage !== pagination.value.page || nextPerPage !== pagination.value.perPage;

    if (filterChanged || pageChanged) {
      query.value = nextQ;
      pagination.value.page = filterChanged && nextQuery.page === undefined ? 1 : nextPage;
      pagination.value.perPage = nextPerPage;
      loadData();
    }
  }
);

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  selectedFile.value = input.files?.[0] ?? null;
}

async function uploadFile() {
  if (!selectedFile.value) return;
  uploading.value = true;
  error.value = "";
  success.value = "";
  try {
    const form = new FormData();
    form.append("file", selectedFile.value);
    if (uploadAlt.value.trim()) form.append("alt", uploadAlt.value.trim());
    if (uploadTermIds.value.length > 0) {
      form.append("termIds", JSON.stringify(uploadTermIds.value));
    }
    await apiFetch("/api/admin/media", { method: "POST", body: form });
    selectedFile.value = null;
    uploadAlt.value = "";
    uploadTermIds.value = [];
    success.value = "Media uploaded.";
    await loadData();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to upload file";
  } finally {
    uploading.value = false;
  }
}

async function saveAlt(id: string) {
  if (!canMutate.value) return;
  error.value = "";
  success.value = "";
  try {
    await apiFetch(`/api/admin/media/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ alt: altDrafts.value[id] ?? "" })
    });
    success.value = "Alt text updated.";
    await loadData();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to update alt text";
  }
}

async function saveTerms(id: string) {
  if (!canMutate.value) return;
  error.value = "";
  success.value = "";
  try {
    await apiFetch(`/api/admin/media/${id}/terms`, {
      method: "PUT",
      body: JSON.stringify({ termIds: termDrafts.value[id] ?? [] })
    });
    success.value = "Media terms updated.";
    await loadData();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to update media terms";
  }
}

async function removeMedia(item: MediaItem) {
  if (!canMutate.value) return;
  if (!window.confirm(`Delete media "${item.alt || item.path}"?`)) return;
  error.value = "";
  success.value = "";
  try {
    await apiFetch(`/api/admin/media/${item.id}`, { method: "DELETE" });
    success.value = "Media deleted.";
    if (items.value.length === 1 && pagination.value.page > 1) {
      pagination.value.page -= 1;
      await syncRouteAndLoad(false);
    } else {
      await loadData();
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && err.code === "MEDIA_IN_USE") {
      error.value = "Cannot delete: this media item is currently referenced by content (MEDIA_IN_USE).";
      return;
    }
    error.value = err instanceof ApiError ? err.message : "Failed to delete media";
  }
}

import { W3Card } from "../components/w3";
import MediaEditView from "./MediaEditView.vue";

const activeMediaId = ref<string | null>(null);

function openMediaModal(id: string) {
  activeMediaId.value = id;
}

function closeMediaModal() {
  activeMediaId.value = null;
}

function onMediaUpdated(updated: MediaItem) {
  const idx = items.value.findIndex((m) => m.id === updated.id);
  if (idx !== -1) {
    items.value[idx] = { ...items.value[idx], ...updated };
  }
}

function onMediaDeleted(id: string) {
  items.value = items.value.filter((m) => m.id !== id);
  pagination.value.total = Math.max(0, pagination.value.total - 1);
  activeMediaId.value = null;
}

onMounted(loadData);
</script>

<template>
  <div>
    <div v-if="error" class="alert alert-error">{{ error }}</div>
    <div v-if="success" class="alert alert-success">{{ success }}</div>

    <W3Card title="Upload Media" collapsible>
      <form @submit.prevent="uploadFile">
        <div class="form-row">
          <div class="form-group">
            <label for="m-file">File (JPEG, PNG, WebP, GIF, PDF — max 10 MB)</label>
            <input id="m-file" type="file" required @change="onFileChange" />
          </div>
          <div class="form-group">
            <label for="m-alt">Alt Text</label>
            <input id="m-alt" v-model="uploadAlt" type="text" placeholder="Describe the file" />
          </div>
        </div>

        <div class="form-group">
          <label for="m-upload-terms">Attach Terms (optional)</label>
          <AsyncEntityPicker
            v-model:model-values="uploadTermIds"
            input-id="m-upload-terms"
            multiple
            :fetch-items="fetchTerms"
            :hydrate-item="hydrateTerm"
            placeholder="Search terms to attach..."
            aria-label="Attach Terms"
          />
        </div>

        <button type="submit" class="btn btn-primary" :disabled="uploading || !selectedFile">
          {{ uploading ? "Uploading..." : "Upload" }}
        </button>
      </form>
    </W3Card>

    <W3Card title="Media Library" collapsible>
      <form class="toolbar" @submit.prevent="syncRouteAndLoad(true)">
        <input v-model="query" type="search" placeholder="Search media..." aria-label="Search media" />
        <button type="submit" class="btn">Search</button>
      </form>

      <div v-if="loading" class="muted">Loading media...</div>
      <div v-else-if="items.length === 0" class="muted">No media found.</div>
      <div v-else class="media-grid">
        <article v-for="item in items" :key="item.id" class="card media-library-card" style="margin-bottom: 0;">
          <button
            type="button"
            class="media-card-link"
            @click="openMediaModal(item.id)"
          >
            <img
              v-if="isImage(item.mimeType)"
              :src="item.url"
              :alt="item.alt || item.path"
              class="media-preview"
            />
            <div v-else class="media-file-placeholder">{{ item.mimeType }}</div>

            <div class="media-card-title">
              {{ item.alt || item.path.split("/").pop() || item.path }}
            </div>

            <p class="muted" style="margin: 0.25rem 0 0.5rem;">
              {{ formatSize(item.sizeBytes) }}
              <span v-if="item.width && item.height"> · {{ item.width }}×{{ item.height }}</span>
              <span v-if="item.updatedAt"> · {{ formatDate(item.updatedAt) }}</span>
            </p>
          </button>

          <div v-if="item.terms && item.terms.length > 0" class="media-term-chips" style="display: flex; flex-wrap: wrap; gap: 0.25rem; margin-bottom: 0.5rem;">
            <span
              v-for="t in item.terms"
              :key="t.id"
              class="badge badge-draft"
            >
              {{ t.name }}
            </span>
          </div>

          <div class="actions">
            <button type="button" class="btn btn-sm" @click="openMediaModal(item.id)">
              {{ canMutate ? "Edit" : "View" }}
            </button>
            <button
              v-if="canMutate"
              type="button"
              class="btn btn-sm btn-danger"
              @click="removeMedia(item)"
            >
              Delete
            </button>
          </div>
        </article>
      </div>

      <PaginationBar
        :page="pagination.page"
        :per-page="pagination.perPage"
        :total="pagination.total"
        :total-pages="pagination.totalPages"
        :loading="loading"
        @update:page="onPageChange"
        @update:per-page="onPerPageChange"
      />
    </W3Card>

    <MediaEditView
      v-if="activeMediaId"
      :media-id-prop="activeMediaId"
      modal
      @close="closeMediaModal"
      @updated="onMediaUpdated"
      @deleted="onMediaDeleted"
    />
  </div>
</template>

<style scoped>
.media-library-card {
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.media-library-card:hover {
  border-color: #0d99ff;
  box-shadow: 0 4px 12px rgba(13, 153, 255, 0.1);
}

.media-card-link {
  display: block;
  width: 100%;
  padding: 0;
  border: none;
  background: transparent;
  text-align: left;
  text-decoration: none;
  color: inherit;
  cursor: pointer;
}

.media-card-title {
  margin-top: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: #1e293b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.media-card-link:hover .media-card-title {
  color: #0d99ff;
}
</style>
