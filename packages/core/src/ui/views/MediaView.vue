<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { apiFetch, ApiError } from "../api";
import { isAdminOrEditor } from "../auth";

interface MediaItem {
  id: string;
  path: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  alt: string;
  termIds?: string[];
}

interface TermItem {
  id: string;
  name: string;
  taxonomy: string;
}

const items = ref<MediaItem[]>([]);
const allTerms = ref<TermItem[]>([]);
const loading = ref(false);
const uploading = ref(false);
const error = ref("");
const success = ref("");

const selectedFile = ref<File | null>(null);
const uploadAlt = ref("");
const uploadTermIds = ref<string[]>([]);
const altDrafts = ref<Record<string, string>>({});
const termDrafts = ref<Record<string, string[]>>({});

const canMutate = computed(() => isAdminOrEditor());

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isImage(mime: string): boolean {
  return mime.startsWith("image/");
}

async function loadData() {
  loading.value = true;
  error.value = "";
  try {
    const [mediaData, termsData] = await Promise.all([
      apiFetch<{ items: MediaItem[] }>("/api/admin/media"),
      apiFetch<{ terms: TermItem[] }>("/api/admin/terms")
    ]);
    items.value = mediaData.items ?? [];
    allTerms.value = termsData.terms ?? [];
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

function toggleDraftTerm(mediaId: string, termId: string) {
  const list = termDrafts.value[mediaId] ?? [];
  if (list.includes(termId)) {
    termDrafts.value[mediaId] = list.filter((id) => id !== termId);
  } else {
    termDrafts.value[mediaId] = [...list, termId];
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
    await loadData();
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && err.code === "MEDIA_IN_USE") {
      error.value = "Cannot delete: this media item is currently referenced by content (MEDIA_IN_USE).";
      return;
    }
    error.value = err instanceof ApiError ? err.message : "Failed to delete media";
  }
}

onMounted(loadData);
</script>

<template>
  <div>
    <div class="page-header">
      <h1>Media Library</h1>
    </div>

    <div v-if="error" class="alert alert-error">{{ error }}</div>
    <div v-if="success" class="alert alert-success">{{ success }}</div>

    <section class="card">
      <h2 style="margin-top: 0; font-size: 1.1rem;">Upload Media</h2>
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

        <div v-if="allTerms.length > 0" class="form-group">
          <label>Attach Terms (optional)</label>
          <div class="checkbox-list">
            <label v-for="t in allTerms" :key="t.id" class="checkbox-item">
              <input v-model="uploadTermIds" type="checkbox" :value="t.id" />
              <span>{{ t.name }} ({{ t.taxonomy }})</span>
            </label>
          </div>
        </div>

        <button type="submit" class="btn btn-primary" :disabled="uploading || !selectedFile">
          {{ uploading ? "Uploading..." : "Upload" }}
        </button>
      </form>
    </section>

    <section>
      <div v-if="loading" class="muted">Loading media...</div>
      <div v-else-if="items.length === 0" class="card muted">No media uploaded yet.</div>
      <div v-else class="media-grid">
        <article v-for="item in items" :key="item.id" class="card" style="margin-bottom: 0;">
          <img
            v-if="isImage(item.mimeType)"
            :src="item.url"
            :alt="item.alt || item.path"
            class="media-preview"
          />
          <div v-else class="media-file-placeholder">{{ item.mimeType }}</div>

          <p class="muted" style="margin: 0.5rem 0;">
            {{ formatSize(item.sizeBytes) }}
            <span v-if="item.width && item.height"> · {{ item.width }}×{{ item.height }}</span>
          </p>

          <div class="form-group">
            <label>Alt Text</label>
            <input v-model="altDrafts[item.id]" type="text" :disabled="!canMutate" />
          </div>

          <div v-if="canMutate && allTerms.length > 0" class="form-group">
            <label>Terms</label>
            <div class="checkbox-list">
              <label v-for="t in allTerms" :key="t.id" class="checkbox-item">
                <input
                  type="checkbox"
                  :checked="(termDrafts[item.id] ?? []).includes(t.id)"
                  @change="toggleDraftTerm(item.id, t.id)"
                />
                <span>{{ t.name }}</span>
              </label>
            </div>
          </div>

          <div v-if="canMutate" class="actions">
            <button type="button" class="btn btn-sm" @click="saveAlt(item.id)">Save Alt</button>
            <button
              v-if="allTerms.length > 0"
              type="button"
              class="btn btn-sm"
              @click="saveTerms(item.id)"
            >
              Save Terms
            </button>
            <button type="button" class="btn btn-sm btn-danger" @click="removeMedia(item)">
              Delete
            </button>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>
