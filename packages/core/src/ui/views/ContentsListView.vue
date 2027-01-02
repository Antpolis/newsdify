<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch, ApiError } from "../api";
import { canEditContent } from "../auth";
import PaginationBar from "../components/PaginationBar.vue";
import { metaState } from "../meta";

interface ContentListItem {
  id: string;
  type: string;
  title: string;
  slug: string;
  status: string;
  authorId: string | null;
  publishedAt: string | null;
  updatedAt: string;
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

function formatDate(value?: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString();
}

const route = useRoute();
const router = useRouter();
const contents = ref<ContentListItem[]>([]);
const typeFilter = ref(typeof route.query.type === "string" ? route.query.type : "");
const statusFilter = ref(typeof route.query.status === "string" ? route.query.status : "");
const query = ref(typeof route.query.q === "string" ? route.query.q : "");
const pagination = ref<PaginationMeta>({
  page: parsePositiveInt(route.query.page, 1),
  perPage: parsePerPage(route.query.perPage),
  total: 0,
  totalPages: 1
});
const loading = ref(false);
const error = ref("");
const syncingRoute = ref(false);
const filterOpen = ref(true);
const listOpen = ref(true);

function resetFilters() {
  typeFilter.value = "";
  statusFilter.value = "";
  query.value = "";
  syncRouteAndLoad(true);
}

const newContentTo = computed(() =>
  typeFilter.value ? { path: "/contents/new", query: { type: typeFilter.value } } : "/contents/new"
);

const pageTitle = computed(() => {
  if (!typeFilter.value) return "Contents";
  const match = metaState.contentTypes.find((ct) => ct.name === typeFilter.value);
  return match ? (match.pluralLabel ?? `${match.label}s`) : "Contents";
});

function buildRouteQuery(): Record<string, string> {
  const nextQuery: Record<string, string> = {};
  if (typeFilter.value) nextQuery.type = typeFilter.value;
  if (statusFilter.value) nextQuery.status = statusFilter.value;
  if (query.value.trim()) nextQuery.q = query.value.trim();
  nextQuery.page = String(pagination.value.page);
  nextQuery.perPage = String(pagination.value.perPage);
  return nextQuery;
}

async function loadContents() {
  loading.value = true;
  error.value = "";
  try {
    const params = new URLSearchParams();
    if (typeFilter.value) params.set("type", typeFilter.value);
    if (statusFilter.value) params.set("status", statusFilter.value);
    if (query.value.trim()) params.set("q", query.value.trim());
    params.set("page", String(pagination.value.page));
    params.set("perPage", String(pagination.value.perPage));
    const data = await apiFetch<{ items: ContentListItem[]; pagination: PaginationMeta }>(
      `/api/admin/contents?${params.toString()}`
    );
    contents.value = data.items ?? [];
    if (data.pagination) {
      pagination.value = data.pagination;
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load contents";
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
    await router.replace({ path: "/contents", query: buildRouteQuery() });
  } finally {
    syncingRoute.value = false;
  }
  await loadContents();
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
    const nextType = typeof nextQuery.type === "string" ? nextQuery.type : "";
    const nextStatus = typeof nextQuery.status === "string" ? nextQuery.status : "";
    const nextQ = typeof nextQuery.q === "string" ? nextQuery.q : "";
    const nextPage = parsePositiveInt(nextQuery.page, 1);
    const nextPerPage = parsePerPage(nextQuery.perPage);

    const filterChanged =
      nextType !== typeFilter.value ||
      nextStatus !== statusFilter.value ||
      nextQ !== query.value;
    const pageChanged =
      nextPage !== pagination.value.page || nextPerPage !== pagination.value.perPage;

    if (filterChanged || pageChanged) {
      typeFilter.value = nextType;
      statusFilter.value = nextStatus;
      query.value = nextQ;
      pagination.value.page = filterChanged && nextQuery.page === undefined ? 1 : nextPage;
      pagination.value.perPage = nextPerPage;
      loadContents();
    }
  }
);

async function removeContent(item: ContentListItem) {
  if (!window.confirm(`Delete "${item.title}"?`)) return;
  error.value = "";
  try {
    await apiFetch(`/api/admin/contents/${item.id}`, { method: "DELETE" });
    if (contents.value.length === 1 && pagination.value.page > 1) {
      pagination.value.page -= 1;
      await syncRouteAndLoad(false);
    } else {
      await loadContents();
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to delete content";
  }
}

onMounted(loadContents);
</script>

<template>
  <div>
    <!-- W3CRM Collapsible Filter Card -->
    <div class="card w3-section-card">
      <div class="w3-card-header" @click="filterOpen = !filterOpen">
        <span class="w3-card-title">
          <svg class="w3-card-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
          Filter
        </span>
        <button type="button" class="w3-collapse-btn" :aria-expanded="filterOpen" aria-label="Toggle filter">
          {{ filterOpen ? "▴" : "▾" }}
        </button>
      </div>

      <div v-show="filterOpen" class="w3-card-body">
        <form class="w3-filter-grid" @submit.prevent="syncRouteAndLoad(true)">
          <input v-model="query" type="search" placeholder="Title or keyword..." aria-label="Search contents" />

          <select v-model="typeFilter" @change="syncRouteAndLoad(true)">
            <option value="">All types</option>
            <option v-for="ct in metaState.contentTypes" :key="ct.name" :value="ct.name">
              {{ ct.label }}
            </option>
          </select>

          <select v-model="statusFilter" @change="syncRouteAndLoad(true)">
            <option value="">Select Status</option>
            <option v-for="st in metaState.contentStatuses" :key="st.name" :value="st.name">
              {{ st.label }}
            </option>
          </select>

          <div class="w3-filter-actions">
            <button type="submit" class="btn w3-btn-info">Filter</button>
            <button type="button" class="btn btn-danger" @click="resetFilters">Remove Filter</button>
          </div>
        </form>
      </div>
    </div>

    <!-- W3CRM Standalone Primary Action Row -->
    <div class="w3-action-bar">
      <router-link :to="newContentTo" class="btn btn-primary">Add Content</router-link>
    </div>

    <!-- W3CRM Collapsible Content List Card -->
    <div class="card w3-section-card">
      <div class="w3-card-header" @click="listOpen = !listOpen">
        <span class="w3-card-title">
          <svg class="w3-card-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          {{ pageTitle }} List
        </span>
        <button type="button" class="w3-collapse-btn" :aria-expanded="listOpen" aria-label="Toggle list">
          {{ listOpen ? "▴" : "▾" }}
        </button>
      </div>

      <div v-show="listOpen" class="w3-card-body">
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
                <th>Published</th>
                <th>Updated</th>
                <th style="text-align: right;">Actions</th>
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
                <td class="muted">{{ formatDate(item.publishedAt) }}</td>
                <td class="muted">{{ formatDate(item.updatedAt) }}</td>
                <td style="text-align: right;">
                  <div class="actions" style="justify-content: flex-end;">
                    <router-link
                      :to="`/contents/${item.id}`"
                      class="w3-action-btn w3-action-edit"
                      :title="canEditContent(item.authorId) ? 'Edit' : 'View'"
                      :aria-label="canEditContent(item.authorId) ? `Edit ${item.title}` : `View ${item.title}`"
                    >
                      ✎
                    </router-link>
                    <button
                      v-if="canEditContent(item.authorId)"
                      type="button"
                      class="w3-action-btn w3-action-delete"
                      title="Delete"
                      :aria-label="`Delete ${item.title}`"
                      @click="removeContent(item)"
                    >
                      ✕
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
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
      </div>
    </div>
  </div>
</template>
