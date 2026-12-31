<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch, ApiError } from "../api";
import { canEditContent } from "../auth";
import { metaState } from "../meta";

interface ContentListItem {
  id: string;
  type: string;
  title: string;
  slug: string;
  status: string;
  authorId: string | null;
  updatedAt: string;
}

const route = useRoute();
const router = useRouter();
const contents = ref<ContentListItem[]>([]);
const typeFilter = ref(typeof route.query.type === "string" ? route.query.type : "");
const statusFilter = ref(typeof route.query.status === "string" ? route.query.status : "");
const query = ref(typeof route.query.q === "string" ? route.query.q : "");
const loading = ref(false);
const error = ref("");

const newContentTo = computed(() =>
  typeFilter.value ? { path: "/contents/new", query: { type: typeFilter.value } } : "/contents/new"
);

const pageTitle = computed(() => {
  if (!typeFilter.value) return "Contents";
  const match = metaState.contentTypes.find((ct) => ct.name === typeFilter.value);
  return match ? (match.pluralLabel ?? `${match.label}s`) : "Contents";
});

async function loadContents() {
  loading.value = true;
  error.value = "";
  try {
    const params = new URLSearchParams();
    if (typeFilter.value) params.set("type", typeFilter.value);
    if (statusFilter.value) params.set("status", statusFilter.value);
    if (query.value.trim()) params.set("q", query.value.trim());
    const qs = params.toString();
    const data = await apiFetch<{ contents: ContentListItem[] }>(
      `/api/admin/contents${qs ? `?${qs}` : ""}`
    );
    contents.value = data.contents ?? [];
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load contents";
  } finally {
    loading.value = false;
  }
}

function syncRouteAndLoad() {
  const nextQuery: Record<string, string> = {};
  if (typeFilter.value) nextQuery.type = typeFilter.value;
  if (statusFilter.value) nextQuery.status = statusFilter.value;
  if (query.value.trim()) nextQuery.q = query.value.trim();
  router.replace({ path: "/contents", query: nextQuery });
  loadContents();
}

watch(
  () => route.query.type,
  (nextType) => {
    const normalized = typeof nextType === "string" ? nextType : "";
    if (normalized !== typeFilter.value) {
      typeFilter.value = normalized;
      loadContents();
    }
  }
);

async function removeContent(item: ContentListItem) {
  if (!window.confirm(`Delete "${item.title}"?`)) return;
  error.value = "";
  try {
    await apiFetch(`/api/admin/contents/${item.id}`, { method: "DELETE" });
    await loadContents();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to delete content";
  }
}

onMounted(loadContents);
</script>

<template>
  <div>
    <div class="page-header">
      <h1>{{ pageTitle }}</h1>
      <router-link :to="newContentTo" class="btn btn-primary">New Content</router-link>
    </div>

    <div class="card">
      <form class="toolbar" @submit.prevent="syncRouteAndLoad">
        <select v-model="typeFilter" @change="syncRouteAndLoad">
          <option value="">All types</option>
          <option v-for="ct in metaState.contentTypes" :key="ct.name" :value="ct.name">
            {{ ct.label }}
          </option>
        </select>

        <select v-model="statusFilter" @change="syncRouteAndLoad">
          <option value="">All statuses</option>
          <option v-for="st in metaState.contentStatuses" :key="st.name" :value="st.name">
            {{ st.label }}
          </option>
        </select>

        <input v-model="query" type="search" placeholder="Search..." />
        <button type="submit" class="btn">Filter</button>
      </form>

      <div v-if="error" class="alert alert-error">{{ error }}</div>

      <div v-if="loading" class="muted">Loading contents...</div>
      <div v-else-if="contents.length === 0" class="muted">No contents found.</div>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Title</th>
              <th>Type</th>
              <th>Slug</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in contents" :key="item.id">
              <td>
                <router-link :to="`/contents/${item.id}`">{{ item.title }}</router-link>
              </td>
              <td>{{ item.type }}</td>
              <td class="muted">{{ item.slug }}</td>
              <td>
                <span :class="['badge', item.status === 'published' ? 'badge-published' : 'badge-draft']">
                  {{ item.status }}
                </span>
              </td>
              <td>
                <div class="actions">
                  <router-link :to="`/contents/${item.id}`" class="btn btn-sm">
                    {{ canEditContent(item.authorId) ? "Edit" : "View" }}
                  </router-link>
                  <button
                    v-if="canEditContent(item.authorId)"
                    type="button"
                    class="btn btn-sm btn-danger"
                    @click="removeContent(item)"
                  >
                    Delete
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>
