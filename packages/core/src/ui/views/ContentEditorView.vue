<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch, ApiError } from "../api";
import { authState, canEditContent } from "../auth";
import RichTextEditor from "../components/RichTextEditor.vue";
import { metaState } from "../meta";
import { getEnabledContentEditorPanels } from "../modules";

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
}

interface ContentMediaLink {
  mediaId: string;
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
  terms?: ContentTermLink[];
  media?: ContentMediaLink[];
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
const coverMediaId = ref("");
const authorId = ref<string | null>(null);
const selectedAuthorId = ref("");
const publishedAtInput = ref("");
const originalPublishedAt = ref<string | null>(null);
const originalPublishedAtInput = ref("");

const allTerms = ref<TermItem[]>([]);
const allMedia = ref<MediaItem[]>([]);
const allUsers = ref<UserItem[]>([]);
const linkedTerms = ref<ContentTermLink[]>([]);
const linkedMedia = ref<ContentMediaLink[]>([]);

const newMediaId = ref("");
const newMediaRole = ref("inline");
const newMediaPosition = ref(0);

const loading = ref(false);
const saving = ref(false);
const error = ref("");
const success = ref("");

const isAdmin = computed(() => authState.user?.role === "admin");
const readOnly = computed(() => !isNew.value && !canEditContent(authorId.value));
const contentEditorPanels = computed(() => getEnabledContentEditorPanels());

function isTermSelected(termId: string): boolean {
  return linkedTerms.value.some((t) => t.termId === termId);
}

function isPrimaryTerm(termId: string): boolean {
  return linkedTerms.value.some((t) => t.termId === termId && t.isPrimary);
}

function toggleTerm(termId: string) {
  if (isTermSelected(termId)) {
    linkedTerms.value = linkedTerms.value.filter((t) => t.termId !== termId);
  } else {
    linkedTerms.value.push({ termId, isPrimary: false });
  }
}

function togglePrimaryTerm(termId: string) {
  const existing = linkedTerms.value.find((t) => t.termId === termId);
  if (!existing) {
    linkedTerms.value.push({ termId, isPrimary: true });
  } else {
    existing.isPrimary = !existing.isPrimary;
  }
}

function addMediaLink() {
  if (!newMediaId.value) return;
  linkedMedia.value.push({
    mediaId: newMediaId.value,
    role: newMediaRole.value.trim() || "inline",
    position: Number(newMediaPosition.value) || 0
  });
  newMediaId.value = "";
  newMediaPosition.value = linkedMedia.value.length;
}

function removeMediaLink(index: number) {
  linkedMedia.value.splice(index, 1);
}

function mediaLabel(id: string): string {
  const item = allMedia.value.find((m) => m.id === id);
  return item ? `${item.alt || item.path} (${item.mimeType})` : id;
}

async function loadOptions() {
  const [termsData, mediaData] = await Promise.all([
    apiFetch<{ terms: TermItem[] }>("/api/admin/terms"),
    apiFetch<{ items: MediaItem[] }>("/api/admin/media")
  ]);
  allTerms.value = termsData.terms ?? [];
  allMedia.value = mediaData.items ?? [];

  if (isAdmin.value) {
    try {
      const usersData = await apiFetch<{ users: UserItem[] }>("/api/admin/users");
      allUsers.value = usersData.users ?? [];
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 403)) {
        throw err;
      }
      allUsers.value = [];
    }
  }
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
  authorId.value = record.authorId;
  selectedAuthorId.value = record.authorId ?? "";
  originalPublishedAt.value = record.publishedAt ?? null;
  publishedAtInput.value = toDateTimeLocal(record.publishedAt);
  originalPublishedAtInput.value = publishedAtInput.value;
  coverMediaId.value = record.coverMediaId ?? "";
  linkedTerms.value = (record.terms ?? []).map((t) => ({
    termId: t.termId,
    isPrimary: Boolean(t.isPrimary)
  }));
  linkedMedia.value = (record.media ?? []).map((m) => ({
    mediaId: m.mediaId,
    role: m.role,
    position: m.position
  }));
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
    terms: linkedTerms.value,
    media: linkedMedia.value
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
    await loadOptions();
    await loadContent();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load editor";
  } finally {
    loading.value = false;
  }
});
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
    <form v-else class="card" @submit.prevent="save">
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

      <div class="form-row">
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
            <option v-for="st in metaState.contentStatuses" :key="st.name" :value="st.name">
              {{ st.label }}
            </option>
          </select>
        </div>
      </div>

      <div class="form-row">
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
          <select
            v-if="isAdmin"
            id="c-author"
            v-model="selectedAuthorId"
            :disabled="readOnly"
          >
            <option value="">Unassigned</option>
            <option v-for="u in allUsers" :key="u.id" :value="u.id">
              {{ u.name }} ({{ u.email }})
            </option>
          </select>
          <input
            v-else
            id="c-author"
            type="text"
            :value="authorId || (isNew ? authState.user?.name || authState.user?.email || 'Current user' : 'Unassigned')"
            disabled
          />
        </div>
      </div>

      <div class="form-group">
        <label for="c-excerpt">Excerpt</label>
        <input id="c-excerpt" v-model="excerpt" type="text" :disabled="readOnly" />
      </div>

      <div class="form-group">
        <label>Body</label>
        <RichTextEditor
          v-model="bodyHtml"
          mode="full"
          :disabled="readOnly"
          :media-items="allMedia"
        />
      </div>

      <div class="form-group">
        <label for="c-cover">Cover Media</label>
        <select id="c-cover" v-model="coverMediaId" :disabled="readOnly">
          <option value="">None</option>
          <option v-for="m in allMedia" :key="m.id" :value="m.id">
            {{ m.alt || m.path }} ({{ m.mimeType }})
          </option>
        </select>
      </div>

      <div class="form-group">
        <label>Linked Terms</label>
        <div v-if="allTerms.length === 0" class="muted">No terms available yet.</div>
        <div v-else class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Link</th>
                <th>Name</th>
                <th>Taxonomy</th>
                <th>Primary</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="term in allTerms" :key="term.id">
                <td>
                  <input
                    type="checkbox"
                    style="width: auto;"
                    :checked="isTermSelected(term.id)"
                    :disabled="readOnly"
                    @change="toggleTerm(term.id)"
                  />
                </td>
                <td>{{ term.name }}</td>
                <td class="muted">{{ term.taxonomy }}</td>
                <td>
                  <input
                    type="checkbox"
                    style="width: auto;"
                    :checked="isPrimaryTerm(term.id)"
                    :disabled="readOnly || !isTermSelected(term.id)"
                    @change="togglePrimaryTerm(term.id)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="form-group">
        <label>Linked Media</label>
        <div v-if="!readOnly" class="toolbar">
          <select v-model="newMediaId">
            <option value="">Select media...</option>
            <option v-for="m in allMedia" :key="m.id" :value="m.id">
              {{ m.alt || m.path }}
            </option>
          </select>
          <input v-model="newMediaRole" type="text" placeholder="role (e.g. inline)" style="max-width: 160px;" />
          <input v-model.number="newMediaPosition" type="number" min="0" style="max-width: 100px;" />
          <button type="button" class="btn" @click="addMediaLink">Add Media</button>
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
                <td>{{ mediaLabel(link.mediaId) }}</td>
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

      <div
        v-for="panel in contentEditorPanels"
        :key="`${panel.moduleId}-${panel.id}`"
        class="form-group"
      >
        <label>{{ panel.title }}</label>
        <component
          :is="panel.component"
          :content-id="contentId"
          :type="type"
          :title="title"
          :slug="slug"
          :read-only="readOnly"
        />
      </div>

      <div v-if="!readOnly" class="actions">
        <button type="submit" class="btn btn-primary" :disabled="saving">
          {{ saving ? "Saving..." : isNew ? "Create Content" : "Save Changes" }}
        </button>
      </div>
    </form>
  </div>
</template>
