<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch, ApiError } from "../api";
import { authState, canEditContent } from "../auth";
import AsyncEntityPicker, { type EntityPickerItem } from "../components/AsyncEntityPicker.vue";
import RichTextEditor from "../components/RichTextEditor.vue";
import { metaState } from "../meta";
import { getEnabledContentEditorPanels, isModuleEnabled } from "../modules";
import { fetchWorkflowSettings, type WorkflowSettings } from "../modules/workflow/api";
import MultiLangContentPanel from "../multilang/MultiLangContentPanel.vue";

interface UserItem {
  id: string;
  email: string;
  name: string;
  role: string;
}

interface TermItem {
  id: string;
  taxonomy: string;
  name: string;
  slug: string;
}

interface MediaItem {
  id: string;
  path: string;
  url: string;
  alt: string;
  mimeType: string;
}

interface ContentTermLink {
  termId: string;
  isPrimary: boolean;
  name?: string;
  taxonomy?: string;
}

interface ContentMediaLink {
  mediaId: string;
  role: string;
  position: number;
  label?: string;
}

interface ContentTermApiItem {
  id?: string;
  termId?: string;
  name?: string;
  taxonomy?: string;
  isPrimary?: boolean;
}

interface ContentMediaApiItem {
  id?: string;
  mediaId?: string;
  path?: string;
  alt?: string;
  mimeType?: string;
  role: string;
  position: number;
}

interface ContentDto {
  id: string;
  type: string;
  title: string;
  slug: string;
  excerpt: string | null;
  body: string;
  bodyText: string;
  status: string;
  authorId: string | null;
  publishedAt: string | null;
  coverMediaId: string | null;
  terms?: ContentTermApiItem[];
  media?: ContentMediaApiItem[];
}

function toDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromDateTimeLocal(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

const route = useRoute();
const router = useRouter();

const isNew = computed(() => !route.params.id);
const contentId = computed(() => (route.params.id ? String(route.params.id) : ""));

const defaultType = computed(() => metaState.contentTypes[0]?.name ?? "article");
const initialType =
  typeof route.query.type === "string" &&
  metaState.contentTypes.some((ct) => ct.name === route.query.type)
    ? route.query.type
    : defaultType.value;
const type = ref(initialType);
const title = ref("");
const slug = ref("");
const excerpt = ref("");
const bodyHtml = ref("");
const status = ref("draft");
const originalStatus = ref("draft");
const workflowSettings = ref<WorkflowSettings | null>(null);
const coverMediaId = ref("");
const authorId = ref<string | null>(null);
const selectedAuthorId = ref("");
const publishedAtInput = ref("");
const originalPublishedAt = ref<string | null>(null);
const originalPublishedAtInput = ref("");

const linkedTerms = ref<ContentTermLink[]>([]);
const linkedMedia = ref<ContentMediaLink[]>([]);
const pickedTermIds = computed<string[]>({
  get: () => linkedTerms.value.map((t) => t.termId),
  set: (ids) => {
    const existingMap = new Map(linkedTerms.value.map((t) => [t.termId, t]));
    linkedTerms.value = ids.map(
      (id) => existingMap.get(id) ?? { termId: id, isPrimary: false }
    );
  }
});

const newMediaId = ref("");
const newMediaRole = ref("inline");
const newMediaPosition = ref(0);
const newMediaItem = ref<EntityPickerItem | null>(null);
const mediaLabelCache = ref<Record<string, string>>({});

const loading = ref(false);
const saving = ref(false);
const error = ref("");
const success = ref("");

const isAdmin = computed(() => authState.user?.role === "admin");
const readOnly = computed(() => !isNew.value && !canEditContent(authorId.value));
const contentEditorPanels = computed(() => getEnabledContentEditorPanels());

const availableStatusOptions = computed(() => {
  if (!isModuleEnabled("workflow") || !workflowSettings.value) {
    return metaState.contentStatuses;
  }
  if (!workflowSettings.value.enabledContentTypes.includes(type.value)) {
    return metaState.contentStatuses;
  }
  const role = authState.user?.role ?? "";
  const allowed = new Set(workflowSettings.value.roleStatusPermissions[role] ?? []);
  if (originalStatus.value === "published") {
    allowed.add("published");
    allowed.add("draft");
  }
  allowed.add(status.value);
  return metaState.contentStatuses.filter((st) => allowed.has(st.name));
});

const initialTermItems = computed<EntityPickerItem[]>(() =>
  linkedTerms.value
    .filter((t) => t.name)
    .map((t) => ({ id: t.termId, label: t.name!, sublabel: t.taxonomy }))
);

function isImageMime(mime: string): boolean {
  return mime.startsWith("image/");
}

function toMediaPickerItem(m: MediaItem): EntityPickerItem {
  return {
    id: m.id,
    label: m.alt || m.path,
    sublabel: m.mimeType,
    thumbnailUrl: isImageMime(m.mimeType) ? m.url : undefined
  };
}

async function fetchUsers(q: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams();
  params.set("perPage", "20");
  if (q) params.set("q", q);
  const res = await apiFetch<{ items: UserItem[] }>(`/api/admin/users?${params.toString()}`);
  return (res.items ?? []).map((u) => ({
    id: u.id,
    label: u.name,
    sublabel: u.email
  }));
}

async function hydrateUser(id: string): Promise<EntityPickerItem | null> {
  try {
    const u = await apiFetch<UserItem>(`/api/admin/users/${id}`);
    return { id: u.id, label: u.name, sublabel: u.email };
  } catch {
    return null;
  }
}

async function fetchMedia(q: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams();
  params.set("perPage", "20");
  if (q) params.set("q", q);
  const res = await apiFetch<{ items: MediaItem[] }>(`/api/admin/media?${params.toString()}`);
  return (res.items ?? []).map(toMediaPickerItem);
}

async function hydrateMedia(id: string): Promise<EntityPickerItem | null> {
  try {
    const m = await apiFetch<MediaItem>(`/api/admin/media/${id}`);
    const item = toMediaPickerItem(m);
    mediaLabelCache.value = { ...mediaLabelCache.value, [m.id]: item.label };
    return item;
  } catch {
    return null;
  }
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

function onSelectTerm(item: EntityPickerItem) {
  const existing = linkedTerms.value.find((t) => t.termId === item.id);
  if (existing) {
    existing.name = item.label;
    existing.taxonomy = item.sublabel;
  } else {
    linkedTerms.value.push({
      termId: item.id,
      isPrimary: false,
      name: item.label,
      taxonomy: item.sublabel
    });
  }
}

function removeLinkedTerm(termId: string) {
  linkedTerms.value = linkedTerms.value.filter((t) => t.termId !== termId);
}

function togglePrimaryTerm(termId: string) {
  const existing = linkedTerms.value.find((t) => t.termId === termId);
  if (existing) {
    existing.isPrimary = !existing.isPrimary;
  }
}

function onSelectNewMedia(item: EntityPickerItem) {
  newMediaItem.value = item;
  mediaLabelCache.value = { ...mediaLabelCache.value, [item.id]: item.label };
}

function addMediaLink() {
  if (!newMediaId.value) return;
  linkedMedia.value.push({
    mediaId: newMediaId.value,
    role: newMediaRole.value.trim() || "inline",
    position: Number(newMediaPosition.value) || 0,
    label: newMediaItem.value?.label || mediaLabelCache.value[newMediaId.value]
  });
  newMediaId.value = "";
  newMediaItem.value = null;
  newMediaPosition.value = linkedMedia.value.length;
}

function removeMediaLink(index: number) {
  linkedMedia.value.splice(index, 1);
}

function mediaLabel(link: ContentMediaLink): string {
  return link.label || mediaLabelCache.value[link.mediaId] || link.mediaId;
}

async function loadContent() {
  if (isNew.value) {
    selectedAuthorId.value = authState.user?.id ?? "";
    publishedAtInput.value = "";
    originalPublishedAt.value = null;
    originalPublishedAtInput.value = "";
    return;
  }
  const record = await apiFetch<ContentDto>(`/api/admin/contents/${contentId.value}`);
  type.value = record.type;
  title.value = record.title;
  slug.value = record.slug;
  excerpt.value = record.excerpt ?? "";
  bodyHtml.value = record.body || record.bodyText || "";
  status.value = record.status;
  originalStatus.value = record.status;
  authorId.value = record.authorId;
  selectedAuthorId.value = record.authorId ?? "";
  originalPublishedAt.value = record.publishedAt ?? null;
  publishedAtInput.value = toDateTimeLocal(record.publishedAt);
  originalPublishedAtInput.value = publishedAtInput.value;
  coverMediaId.value = record.coverMediaId ?? "";
  linkedTerms.value = (record.terms ?? [])
    .map((t) => ({
      termId: t.id ?? t.termId ?? "",
      isPrimary: Boolean(t.isPrimary),
      name: t.name,
      taxonomy: t.taxonomy
    }))
    .filter((t) => Boolean(t.termId));
  linkedMedia.value = (record.media ?? [])
    .map((m) => {
      const id = m.id ?? m.mediaId ?? "";
      const label = m.alt || m.path || "";
      if (id && label) {
        mediaLabelCache.value = { ...mediaLabelCache.value, [id]: label };
      }
      return {
        mediaId: id,
        role: m.role,
        position: m.position,
        label: label || undefined
      };
    })
    .filter((m) => Boolean(m.mediaId));
}

async function save() {
  if (readOnly.value) return;
  saving.value = true;
  error.value = "";
  success.value = "";

  const resolvedPublishedAt =
    publishedAtInput.value === originalPublishedAtInput.value
      ? originalPublishedAt.value
      : fromDateTimeLocal(publishedAtInput.value);

  const payload: Record<string, unknown> = {
    type: type.value,
    title: title.value.trim(),
    slug: slug.value.trim() || undefined,
    excerpt: excerpt.value.trim() || null,
    bodyText: bodyHtml.value,
    bodyFormat: "html" as const,
    status: status.value,
    publishedAt: resolvedPublishedAt,
    coverMediaId: coverMediaId.value || null,
    terms: linkedTerms.value.map((t) => ({ termId: t.termId, isPrimary: t.isPrimary })),
    media: linkedMedia.value.map((m) => ({
      mediaId: m.mediaId,
      role: m.role,
      position: m.position
    }))
  };

  if (isAdmin.value) {
    payload.authorId = selectedAuthorId.value || null;
  }

  try {
    if (isNew.value) {
      const created = await apiFetch<ContentDto>("/api/admin/contents", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      router.replace({ name: "content-edit", params: { id: created.id } });
    } else {
      const updated = await apiFetch<ContentDto>(`/api/admin/contents/${contentId.value}`, {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      authorId.value = updated.authorId ?? authorId.value;
      selectedAuthorId.value = updated.authorId ?? selectedAuthorId.value;
      originalStatus.value = updated.status;
      originalPublishedAt.value = updated.publishedAt ?? null;
      publishedAtInput.value = toDateTimeLocal(updated.publishedAt);
      originalPublishedAtInput.value = publishedAtInput.value;
      success.value = "Content saved.";
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to save content";
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  loading.value = true;
  error.value = "";
  try {
    await loadContent();
    if (isModuleEnabled("workflow")) {
      try {
        const res = await fetchWorkflowSettings();
        workflowSettings.value = res.settings;
      } catch {
        workflowSettings.value = null;
      }
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load editor";
  } finally {
    loading.value = false;
  }
});

const publishOpen = ref(true);
const coverOpen = ref(true);
const termsOpen = ref(true);
const mediaOpen = ref(true);
const translationsOpen = ref(true);
</script>

<template>
  <div>
    <div class="page-header">
      <h1>{{ isNew ? "New Content" : readOnly ? "View Content" : "Edit Content" }}</h1>
      <router-link to="/contents" class="btn">Back to Contents</router-link>
    </div>

    <div v-if="error" class="alert alert-error">{{ error }}</div>
    <div v-if="success" class="alert alert-success">{{ success }}</div>
    <div v-if="readOnly" class="alert alert-warn">
      You can view this content, but only its author, an editor, or an admin can edit it.
    </div>

    <div v-if="loading" class="muted">Loading...</div>
    <form v-else class="w3-editor-grid" @submit.prevent="save">
      <!-- Left 8/12: Main Content, Media, Translations & Module Panels -->
      <div class="w3-editor-main">
        <div class="card w3-section-card">
          <div class="w3-card-header">
            <span class="w3-card-title">Content</span>
          </div>
          <div class="w3-card-body">
            <div class="form-row">
              <div class="form-group">
                <label for="c-title">Title</label>
                <input id="c-title" v-model="title" type="text" required :disabled="readOnly" />
              </div>
              <div class="form-group">
                <label for="c-slug">Slug (optional)</label>
                <input id="c-slug" v-model="slug" type="text" :disabled="readOnly" placeholder="auto-generated" />
              </div>
            </div>

            <div class="form-group">
              <label for="c-excerpt">Excerpt</label>
              <input id="c-excerpt" v-model="excerpt" type="text" :disabled="readOnly" />
            </div>

            <div class="form-group" style="margin-bottom: 0;">
              <label>Body</label>
              <RichTextEditor
                v-model="bodyHtml"
                mode="full"
                :disabled="readOnly"
              />
            </div>
          </div>
        </div>

        <div class="card w3-section-card">
          <div class="w3-card-header" @click="mediaOpen = !mediaOpen">
            <span class="w3-card-title">Linked Media</span>
            <button type="button" class="w3-collapse-btn" :aria-expanded="mediaOpen" aria-label="Toggle linked media">
              {{ mediaOpen ? "▴" : "▾" }}
            </button>
          </div>
          <div v-show="mediaOpen" class="w3-card-body">
            <div v-if="!readOnly" class="toolbar">
              <div style="flex: 1; min-width: 220px;">
                <AsyncEntityPicker
                  v-model="newMediaId"
                  :fetch-items="fetchMedia"
                  :hydrate-item="hydrateMedia"
                  placeholder="Search media to link..."
                  aria-label="Linked Media"
                  @select="onSelectNewMedia"
                />
              </div>
              <input v-model="newMediaRole" type="text" placeholder="role (e.g. inline)" style="max-width: 160px;" />
              <input v-model.number="newMediaPosition" type="number" min="0" style="max-width: 100px;" />
              <button type="button" class="btn w3-btn-info" :disabled="!newMediaId" @click="addMediaLink">Add Media</button>
            </div>

            <div v-if="linkedMedia.length === 0" class="muted">No linked media.</div>
            <div v-else class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Media</th>
                    <th>Role</th>
                    <th>Position</th>
                    <th v-if="!readOnly">Action</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(link, idx) in linkedMedia" :key="`${link.mediaId}-${link.role}-${idx}`">
                    <td>{{ mediaLabel(link) }}</td>
                    <td>{{ link.role }}</td>
                    <td>{{ link.position }}</td>
                    <td v-if="!readOnly">
                      <button type="button" class="btn btn-sm btn-danger" @click="removeMediaLink(idx)">
                        Remove
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="card w3-section-card">
          <div class="w3-card-header" @click="translationsOpen = !translationsOpen">
            <span class="w3-card-title">Translations</span>
            <button type="button" class="w3-collapse-btn" :aria-expanded="translationsOpen" aria-label="Toggle translations">
              {{ translationsOpen ? "▴" : "▾" }}
            </button>
          </div>
          <div v-show="translationsOpen" class="w3-card-body">
            <MultiLangContentPanel
              :content-id="contentId"
              :type="type"
              :title="title"
              :slug="slug"
              :read-only="readOnly"
            />
          </div>
        </div>

        <div
          v-for="panel in contentEditorPanels"
          :key="`${panel.moduleId}-${panel.id}`"
          class="card w3-section-card"
        >
          <div class="w3-card-header">
            <span class="w3-card-title">{{ panel.title }}</span>
          </div>
          <div class="w3-card-body">
            <component
              :is="panel.component"
              :content-id="contentId"
              :type="type"
              :title="title"
              :slug="slug"
              :read-only="readOnly"
            />
          </div>
        </div>
      </div>

      <!-- Right 4/12: Publish, Cover Media, Linked Terms -->
      <div class="w3-editor-side">
        <div class="card w3-section-card">
          <div class="w3-card-header" @click="publishOpen = !publishOpen">
            <span class="w3-card-title">Publish</span>
            <button type="button" class="w3-collapse-btn" :aria-expanded="publishOpen" aria-label="Toggle publish">
              {{ publishOpen ? "▴" : "▾" }}
            </button>
          </div>
          <div v-show="publishOpen" class="w3-card-body">
            <div class="form-group">
              <label for="c-type">Type</label>
              <select id="c-type" v-model="type" :disabled="readOnly">
                <option v-for="ct in metaState.contentTypes" :key="ct.name" :value="ct.name">
                  {{ ct.label }}
                </option>
              </select>
            </div>

            <div class="form-group">
              <label for="c-status">Status</label>
              <select id="c-status" v-model="status" :disabled="readOnly">
                <option v-for="st in availableStatusOptions" :key="st.name" :value="st.name">
                  {{ st.label }}
                </option>
              </select>
            </div>

            <div class="form-group">
              <label for="c-published-at">Publish Date (optional)</label>
              <div style="display: flex; gap: 0.5rem; align-items: center;">
                <input
                  id="c-published-at"
                  v-model="publishedAtInput"
                  type="datetime-local"
                  :disabled="readOnly"
                />
                <button
                  v-if="!readOnly && publishedAtInput"
                  type="button"
                  class="btn btn-sm"
                  @click="publishedAtInput = ''"
                >
                  Clear
                </button>
              </div>
            </div>

            <div class="form-group">
              <label for="c-author">Author</label>
              <AsyncEntityPicker
                v-if="isAdmin"
                v-model="selectedAuthorId"
                input-id="c-author"
                :fetch-items="fetchUsers"
                :hydrate-item="hydrateUser"
                :disabled="readOnly"
                placeholder="Search author..."
                aria-label="Author"
              />
              <input
                v-else
                id="c-author"
                type="text"
                :value="authorId || (isNew ? authState.user?.name || authState.user?.email || 'Current user' : 'Unassigned')"
                disabled
              />
            </div>

            <div v-if="!readOnly" class="actions" style="margin-top: 1rem;">
              <button type="submit" class="btn btn-primary" style="width: 100%;" :disabled="saving">
                {{ saving ? "Saving..." : isNew ? "Create Content" : "Save Changes" }}
              </button>
            </div>
          </div>
        </div>

        <div class="card w3-section-card">
          <div class="w3-card-header" @click="coverOpen = !coverOpen">
            <span class="w3-card-title">Featured Image</span>
            <button type="button" class="w3-collapse-btn" :aria-expanded="coverOpen" aria-label="Toggle featured image">
              {{ coverOpen ? "▴" : "▾" }}
            </button>
          </div>
          <div v-show="coverOpen" class="w3-card-body">
            <AsyncEntityPicker
              v-model="coverMediaId"
              input-id="c-cover"
              :fetch-items="fetchMedia"
              :hydrate-item="hydrateMedia"
              :disabled="readOnly"
              placeholder="Search cover media..."
              aria-label="Cover Media"
            />
          </div>
        </div>

        <div class="card w3-section-card">
          <div class="w3-card-header" @click="termsOpen = !termsOpen">
            <span class="w3-card-title">Categories &amp; Tags</span>
            <button type="button" class="w3-collapse-btn" :aria-expanded="termsOpen" aria-label="Toggle terms">
              {{ termsOpen ? "▴" : "▾" }}
            </button>
          </div>
          <div v-show="termsOpen" class="w3-card-body">
            <AsyncEntityPicker
              v-if="!readOnly"
              v-model:model-values="pickedTermIds"
              input-id="c-terms"
              multiple
              :fetch-items="fetchTerms"
              :hydrate-item="hydrateTerm"
              :initial-items="initialTermItems"
              placeholder="Search terms to link..."
              aria-label="Linked Terms"
              @select="onSelectTerm"
              @remove="removeLinkedTerm"
            />
            <div v-if="linkedTerms.length === 0" class="muted" style="margin-top: 0.5rem;">
              No terms linked.
            </div>
            <div v-else class="table-wrap" style="margin-top: 0.65rem;">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Primary</th>
                    <th v-if="!readOnly"></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="term in linkedTerms" :key="term.termId">
                    <td>
                      <div>{{ term.name || term.termId }}</div>
                      <div class="muted">{{ term.taxonomy || "-" }}</div>
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        style="width: auto;"
                        :checked="term.isPrimary"
                        :disabled="readOnly"
                        @change="togglePrimaryTerm(term.termId)"
                      />
                    </td>
                    <td v-if="!readOnly" style="text-align: right;">
                      <button
                        type="button"
                        class="w3-action-btn w3-action-delete"
                        title="Remove"
                        @click="removeLinkedTerm(term.termId)"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </form>
  </div>
</template>
