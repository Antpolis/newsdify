<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ApiError } from "../../api";
import { canEditContent, isAdminOrEditor } from "../../auth";
import PaginationBar from "../../components/PaginationBar.vue";
import { metaState } from "../../meta";
import {
  fetchWorkflowQueue,
  WORKFLOW_STATUS_OPTIONS,
  type WorkflowQueueItem
} from "./api";

const VALID_PAGE_SIZE = [20, 50, 100];

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  in_review: "In Review",
  changes_requested: "Changes Requested",
  approved: "Approved",
  scheduled: "Scheduled",
  published: "Published"
};

function parsePositiveInt(value: unknown, fallback: number): number {
  const num = typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(num) && num > 0 ? num : fallback;
}

function parsePageSize(value: unknown): number {
  const parsed = parsePositiveInt(value, 20);
  return VALID_PAGE_SIZE.includes(parsed) ? parsed : 20;
}

function formatDateTime(value?: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

function formatStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function statusBadgeClass(status: string): string {
  if (status === "published" || status === "approved") return "badge-published";
  if (status === "changes_requested") return "badge-changes";
  if (status === "in_review") return "badge-review";
  if (status === "scheduled") return "badge-scheduled";
  return "badge-draft";
}

function approvalBadgeClass(item: WorkflowQueueItem): string {
  if (item.requiredApprovals > 0 && item.approvalCount >= item.requiredApprovals) {
    return "badge-published";
  }
  if (item.approvalCount > 0) return "badge-review";
  return "badge-draft";
}

const route = useRoute();
const router = useRouter();

const items = ref<WorkflowQueueItem[]>([]);
const statusFilter = ref(typeof route.query.status === "string" ? route.query.status : "");
const typeFilter = ref(typeof route.query.type === "string" ? route.query.type : "");
const authorFilter = ref(typeof route.query.authorId === "string" ? route.query.authorId : "");
const page = ref(parsePositiveInt(route.query.page, 1));
const pageSize = ref(parsePageSize(route.query.pageSize));
const total = ref(0);
const loading = ref(false);
const error = ref("");
const syncingRoute = ref(false);

const canFilterAuthor = computed(() => isAdminOrEditor());
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));

function buildRouteQuery(): Record<string, string> {
  const nextQuery: Record<string, string> = {};
  if (statusFilter.value) nextQuery.status = statusFilter.value;
  if (typeFilter.value) nextQuery.type = typeFilter.value;
  if (canFilterAuthor.value && authorFilter.value.trim()) {
    nextQuery.authorId = authorFilter.value.trim();
  }
  nextQuery.page = String(page.value);
  nextQuery.pageSize = String(pageSize.value);
  return nextQuery;
}

async function loadQueue() {
  loading.value = true;
  error.value = "";
  try {
    const data = await fetchWorkflowQueue({
      status: statusFilter.value || undefined,
      type: typeFilter.value || undefined,
      authorId: canFilterAuthor.value ? authorFilter.value.trim() || undefined : undefined,
      page: page.value,
      pageSize: pageSize.value
    });
    items.value = data.items ?? [];
    total.value = data.total ?? 0;
    if (data.page) page.value = data.page;
    if (data.pageSize) pageSize.value = data.pageSize;
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load editorial queue";
  } finally {
    loading.value = false;
  }
}

async function syncRouteAndLoad(resetPage = false) {
  if (resetPage) {
    page.value = 1;
  }
  syncingRoute.value = true;
  try {
    await router.replace({ path: "/workflow", query: buildRouteQuery() });
  } finally {
    syncingRoute.value = false;
  }
  await loadQueue();
}

function onPageChange(nextPage: number) {
  page.value = nextPage;
  syncRouteAndLoad(false);
}

function onPageSizeChange(nextPageSize: number) {
  pageSize.value = nextPageSize;
  syncRouteAndLoad(true);
}

function resetFilters() {
  statusFilter.value = "";
  typeFilter.value = "";
  authorFilter.value = "";
  syncRouteAndLoad(true);
}

watch(
  () => route.query,
  (nextQuery) => {
    if (syncingRoute.value) return;
    const nextStatus = typeof nextQuery.status === "string" ? nextQuery.status : "";
    const nextType = typeof nextQuery.type === "string" ? nextQuery.type : "";
    const nextAuthor = typeof nextQuery.authorId === "string" ? nextQuery.authorId : "";
    const nextPage = parsePositiveInt(nextQuery.page, 1);
    const nextPageSize = parsePageSize(nextQuery.pageSize);

    const filterChanged =
      nextStatus !== statusFilter.value ||
      nextType !== typeFilter.value ||
      nextAuthor !== authorFilter.value;
    const pageChanged = nextPage !== page.value || nextPageSize !== pageSize.value;

    if (filterChanged || pageChanged) {
      statusFilter.value = nextStatus;
      typeFilter.value = nextType;
      authorFilter.value = nextAuthor;
      page.value = filterChanged && nextQuery.page === undefined ? 1 : nextPage;
      pageSize.value = nextPageSize;
      loadQueue();
    }
  }
);

onMounted(loadQueue);
</script>

<template>
  <div>
    <div class="page-header">
      <h1>Editorial Workflow</h1>
      <router-link to="/contents/new" class="btn btn-primary">New Content</router-link>
    </div>

    <div class="card">
      <form class="toolbar" @submit.prevent="syncRouteAndLoad(true)">
        <select
          v-model="statusFilter"
          aria-label="Filter by workflow status"
          @change="syncRouteAndLoad(true)"
        >
          <option value="">All statuses</option>
          <option v-for="st in WORKFLOW_STATUS_OPTIONS" :key="st" :value="st">
            {{ formatStatusLabel(st) }}
          </option>
        </select>

        <select
          v-model="typeFilter"
          aria-label="Filter by content type"
          @change="syncRouteAndLoad(true)"
        >
          <option value="">All types</option>
          <option v-for="ct in metaState.contentTypes" :key="ct.name" :value="ct.name">
            {{ ct.label }}
          </option>
        </select>

        <input
          v-if="canFilterAuthor"
          v-model="authorFilter"
          type="search"
          placeholder="Author ID..."
          aria-label="Filter by author ID"
        />

        <button type="submit" class="btn">Filter</button>
        <button
          v-if="statusFilter || typeFilter || (canFilterAuthor && authorFilter)"
          type="button"
          class="btn"
          @click="resetFilters"
        >
          Clear
        </button>
      </form>

      <div v-if="error" class="alert alert-error">{{ error }}</div>

      <div v-if="loading" class="muted">Loading editorial queue...</div>
      <div v-else-if="items.length === 0" class="muted">
        No items found in the editorial queue.
      </div>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Title</th>
              <th>Type</th>
              <th>Author</th>
              <th>Status</th>
              <th>Approvals</th>
              <th>Scheduled</th>
              <th>Updated</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in items" :key="item.id">
              <td>
                <router-link :to="`/contents/${item.id}`">{{ item.title }}</router-link>
              </td>
              <td>{{ item.type }}</td>
              <td class="muted">{{ item.authorName || item.authorId || "-" }}</td>
              <td>
                <span :class="['badge', statusBadgeClass(item.status)]">
                  {{ formatStatusLabel(item.status) }}
                </span>
              </td>
              <td>
                <span :class="['badge', approvalBadgeClass(item)]">
                  {{ item.approvalCount }} / {{ item.requiredApprovals }}
                </span>
              </td>
              <td class="muted">{{ formatDateTime(item.publishedAt) }}</td>
              <td class="muted">{{ formatDateTime(item.updatedAt) }}</td>
              <td>
                <router-link :to="`/contents/${item.id}`" class="btn btn-sm">
                  {{ canEditContent(item.authorId) ? "Edit" : "View" }}
                </router-link>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <PaginationBar
        :page="page"
        :per-page="pageSize"
        :total="total"
        :total-pages="totalPages"
        :per-page-options="VALID_PAGE_SIZE"
        :loading="loading"
        @update:page="onPageChange"
        @update:per-page="onPageSizeChange"
      />
    </div>
  </div>
</template>

<style scoped>
.badge-review {
  background: rgba(59, 130, 246, 0.14);
  color: #1d4ed8;
}

.badge-changes {
  background: rgba(245, 158, 11, 0.18);
  color: #b45309;
}

.badge-scheduled {
  background: rgba(139, 92, 246, 0.14);
  color: #6d28d9;
}
</style>
