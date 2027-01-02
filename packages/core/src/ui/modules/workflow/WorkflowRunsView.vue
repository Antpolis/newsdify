<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ApiError } from "../../api";
import { isAdminOrEditor } from "../../auth";
import PaginationBar from "../../components/PaginationBar.vue";
import {
  fetchWorkflowDefinitions,
  fetchWorkflowRunDetail,
  fetchWorkflowRuns,
  retryWorkflowRun,
  WORKFLOW_RUN_STATUSES,
  type WorkflowDefinitionItem,
  type WorkflowRunDetail,
  type WorkflowRunStatus,
  type WorkflowRunStepItem,
  type WorkflowRunSummary
} from "./api";

const VALID_PAGE_SIZE = [20, 50, 100];

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  running: "Running",
  waiting_triage: "Waiting Triage",
  completed: "Completed",
  discarded: "Discarded",
  failed: "Failed",
  waiting: "Waiting",
  skipped: "Skipped"
};

const NODE_TYPE_LABELS: Record<string, string> = {
  input: "Input",
  ai: "AI",
  triage: "Triage",
  decision: "Decision",
  create_article: "Create Article"
};

const REDACTED_KEY_PATTERN =
  /^(authorization|proxy-authorization|cookie|set-cookie|password|secret|token|apikey|api_key)$/i;

function parsePositiveInt(value: unknown, fallback: number): number {
  const num = typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(num) && num > 0 ? num : fallback;
}

function parsePageSize(value: unknown): number {
  const parsed = parsePositiveInt(value, 20);
  return VALID_PAGE_SIZE.includes(parsed) ? parsed : 20;
}

function isRunStatus(value: unknown): value is WorkflowRunStatus {
  return (
    typeof value === "string" &&
    (WORKFLOW_RUN_STATUSES as readonly string[]).includes(value)
  );
}

function formatDateTime(value?: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

function formatDuration(startedAt?: string | null, completedAt?: string | null): string {
  if (!startedAt || !completedAt) return "-";
  const start = new Date(startedAt).getTime();
  const end = new Date(completedAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return "-";
  const ms = end - start;
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function formatNodeType(nodeType: string): string {
  return NODE_TYPE_LABELS[nodeType] ?? nodeType;
}

function statusBadgeClass(status: string): string {
  if (status === "completed") return "badge-published";
  if (status === "failed") return "badge-failed";
  if (status === "waiting_triage" || status === "waiting") return "badge-changes";
  if (status === "running") return "badge-review";
  if (status === "discarded" || status === "skipped") return "badge-draft";
  return "badge-scheduled";
}

function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}...` : id;
}

function redactSensitiveValues(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSensitiveValues);
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      output[key] = REDACTED_KEY_PATTERN.test(key) ? "[REDACTED]" : redactSensitiveValues(entry);
    }
    return output;
  }
  return value;
}

function formatJson(value: Record<string, unknown> | undefined | null): string {
  if (!value || Object.keys(value).length === 0) return "{}";
  try {
    return JSON.stringify(redactSensitiveValues(value), null, 2);
  } catch {
    return "{}";
  }
}

const route = useRoute();
const router = useRouter();

const items = ref<WorkflowRunSummary[]>([]);
const definitions = ref<WorkflowDefinitionItem[]>([]);
const statusFilter = ref<WorkflowRunStatus | "">(
  isRunStatus(route.query.status) ? route.query.status : ""
);
const definitionFilter = ref(
  typeof route.query.definitionId === "string" ? route.query.definitionId : ""
);
const page = ref(parsePositiveInt(route.query.page, 1));
const pageSize = ref(parsePageSize(route.query.pageSize));
const total = ref(0);
const loading = ref(false);
const error = ref("");
const syncingRoute = ref(false);

const selectedRunId = ref<string | null>(null);
const selectedRun = ref<WorkflowRunDetail | null>(null);
const detailLoading = ref(false);
const detailError = ref("");
const retrying = ref(false);
const retryNotice = ref("");

const canRetry = computed(() => isAdminOrEditor());
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));

const definitionNameById = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {};
  for (const def of definitions.value) {
    map[def.id] = def.name;
  }
  return map;
});

const chronologicalSteps = computed<WorkflowRunStepItem[]>(() => {
  if (!selectedRun.value?.steps) return [];
  return [...selectedRun.value.steps].sort((a, b) => {
    const aTime = new Date(a.startedAt).getTime();
    const bTime = new Date(b.startedAt).getTime();
    if (Number.isNaN(aTime) || Number.isNaN(bTime)) return 0;
    return aTime - bTime;
  });
});

function definitionLabel(definitionId: string | null): string {
  if (!definitionId) return "-";
  return definitionNameById.value[definitionId] ?? shortId(definitionId);
}

function buildRouteQuery(): Record<string, string> {
  const nextQuery: Record<string, string> = {};
  if (statusFilter.value) nextQuery.status = statusFilter.value;
  if (definitionFilter.value) nextQuery.definitionId = definitionFilter.value;
  nextQuery.page = String(page.value);
  nextQuery.pageSize = String(pageSize.value);
  return nextQuery;
}

async function loadDefinitions() {
  try {
    const data = await fetchWorkflowDefinitions();
    definitions.value = data.items ?? [];
  } catch {
    // Non-blocking: table falls back to shortened definition IDs
  }
}

async function loadRuns() {
  loading.value = true;
  error.value = "";
  try {
    const offset = (page.value - 1) * pageSize.value;
    const data = await fetchWorkflowRuns({
      status: statusFilter.value || undefined,
      definitionId: definitionFilter.value || undefined,
      limit: pageSize.value,
      offset
    });
    items.value = data.items ?? [];
    total.value = data.total ?? 0;
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load workflow runs";
  } finally {
    loading.value = false;
  }
}

async function openInspector(runId: string) {
  selectedRunId.value = runId;
  detailLoading.value = true;
  detailError.value = "";
  retryNotice.value = "";
  try {
    selectedRun.value = await fetchWorkflowRunDetail(runId);
  } catch (err) {
    selectedRun.value = null;
    detailError.value =
      err instanceof ApiError ? err.message : "Failed to load workflow run details";
  } finally {
    detailLoading.value = false;
  }
}

function closeInspector() {
  selectedRunId.value = null;
  selectedRun.value = null;
  detailError.value = "";
  retryNotice.value = "";
}

async function handleRetry() {
  if (!selectedRun.value || selectedRun.value.status !== "failed" || !canRetry.value) return;
  retrying.value = true;
  detailError.value = "";
  retryNotice.value = "";
  try {
    await retryWorkflowRun(selectedRun.value.id);
    retryNotice.value = "Retry queued from the failed node.";
    await Promise.all([openInspector(selectedRun.value.id), loadRuns()]);
  } catch (err) {
    detailError.value =
      err instanceof ApiError ? err.message : "Failed to retry workflow run";
  } finally {
    retrying.value = false;
  }
}

async function syncRouteAndLoad(resetPage = false) {
  if (resetPage) {
    page.value = 1;
  }
  syncingRoute.value = true;
  try {
    await router.replace({ path: "/workflow/runs", query: buildRouteQuery() });
  } finally {
    syncingRoute.value = false;
  }
  await loadRuns();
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
  definitionFilter.value = "";
  syncRouteAndLoad(true);
}

watch(
  () => route.query,
  (nextQuery) => {
    if (syncingRoute.value) return;
    const nextStatus: WorkflowRunStatus | "" = isRunStatus(nextQuery.status)
      ? nextQuery.status
      : "";
    const nextDef = typeof nextQuery.definitionId === "string" ? nextQuery.definitionId : "";
    const nextPage = parsePositiveInt(nextQuery.page, 1);
    const nextPageSize = parsePageSize(nextQuery.pageSize);

    const filterChanged =
      nextStatus !== statusFilter.value || nextDef !== definitionFilter.value;
    const pageChanged = nextPage !== page.value || nextPageSize !== pageSize.value;

    if (filterChanged || pageChanged) {
      statusFilter.value = nextStatus;
      definitionFilter.value = nextDef;
      page.value = filterChanged && nextQuery.page === undefined ? 1 : nextPage;
      pageSize.value = nextPageSize;
      loadRuns();
    }
  }
);

onMounted(() => {
  void loadDefinitions();
  void loadRuns();
});
</script>

<template>
  <div>
    <div class="page-header">
      <h1>Workflow Runs</h1>
      <button type="button" class="btn" :disabled="loading" @click="loadRuns">Refresh</button>
    </div>

    <div class="card">
      <form class="toolbar" @submit.prevent="syncRouteAndLoad(true)">
        <select
          v-model="statusFilter"
          aria-label="Filter by run status"
          @change="syncRouteAndLoad(true)"
        >
          <option value="">All statuses</option>
          <option v-for="st in WORKFLOW_RUN_STATUSES" :key="st" :value="st">
            {{ formatStatusLabel(st) }}
          </option>
        </select>

        <select
          v-model="definitionFilter"
          aria-label="Filter by workflow definition"
          @change="syncRouteAndLoad(true)"
        >
          <option value="">All definitions</option>
          <option v-for="def in definitions" :key="def.id" :value="def.id">
            {{ def.name }}
          </option>
        </select>

        <button type="submit" class="btn">Filter</button>
        <button
          v-if="statusFilter || definitionFilter"
          type="button"
          class="btn"
          @click="resetFilters"
        >
          Clear
        </button>
      </form>

      <div v-if="error" class="alert alert-error">{{ error }}</div>

      <div v-if="loading" class="muted">Loading workflow runs...</div>
      <div v-else-if="items.length === 0" class="muted">No workflow runs found.</div>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Run ID</th>
              <th>Definition</th>
              <th>Trigger</th>
              <th>Status</th>
              <th>Steps</th>
              <th>Created Content</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in items"
              :key="item.id"
              :class="{ 'row-selected': selectedRunId === item.id }"
            >
              <td class="mono">{{ shortId(item.id) }}</td>
              <td>{{ definitionLabel(item.definitionId) }}</td>
              <td class="muted">{{ item.triggerSource }}</td>
              <td>
                <span :class="['badge', statusBadgeClass(item.status)]">
                  {{ formatStatusLabel(item.status) }}
                </span>
              </td>
              <td>{{ item.stepCount }}</td>
              <td>
                <router-link v-if="item.contentId" :to="`/contents/${item.contentId}`">
                  View Draft
                </router-link>
                <span v-else class="muted">-</span>
              </td>
              <td class="muted">{{ formatDateTime(item.createdAt) }}</td>
              <td>
                <button
                  type="button"
                  class="btn btn-sm"
                  @click="openInspector(item.id)"
                >
                  Inspect
                </button>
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

    <div
      v-if="selectedRunId"
      class="inspector-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Workflow run inspector"
      @click.self="closeInspector"
    >
      <div class="inspector-drawer card">
        <div class="inspector-header">
          <div>
            <h2>Run Inspector</h2>
            <p class="mono muted">{{ selectedRunId }}</p>
          </div>
          <div class="inspector-actions">
            <button
              v-if="selectedRun && selectedRun.status === 'failed' && canRetry"
              type="button"
              class="btn btn-primary"
              :disabled="retrying"
              @click="handleRetry"
            >
              {{ retrying ? "Retrying..." : "Retry from Failed Node" }}
            </button>
            <button type="button" class="btn" @click="closeInspector">Close</button>
          </div>
        </div>

        <div v-if="retryNotice" class="alert alert-success">{{ retryNotice }}</div>
        <div v-if="detailError" class="alert alert-error">{{ detailError }}</div>

        <div v-if="detailLoading" class="muted">Loading run details...</div>
        <template v-else-if="selectedRun">
          <dl class="run-meta">
            <div>
              <dt>Status</dt>
              <dd>
                <span :class="['badge', statusBadgeClass(selectedRun.status)]">
                  {{ formatStatusLabel(selectedRun.status) }}
                </span>
              </dd>
            </div>
            <div>
              <dt>Definition</dt>
              <dd>
                {{ definitionLabel(selectedRun.definitionId) }}
                <span class="muted">v{{ selectedRun.definitionVersion }}</span>
              </dd>
            </div>
            <div>
              <dt>Trigger Source</dt>
              <dd>{{ selectedRun.triggerSource }}</dd>
            </div>
            <div>
              <dt>Dedupe Key</dt>
              <dd class="mono">{{ selectedRun.dedupeKey || "-" }}</dd>
            </div>
            <div>
              <dt>Created Content</dt>
              <dd>
                <router-link
                  v-if="selectedRun.contentId"
                  :to="`/contents/${selectedRun.contentId}`"
                >
                  Open Draft ({{ shortId(selectedRun.contentId) }})
                </router-link>
                <span v-else class="muted">-</span>
              </dd>
            </div>
            <div>
              <dt>Created / Completed</dt>
              <dd class="muted">
                {{ formatDateTime(selectedRun.createdAt) }} /
                {{ formatDateTime(selectedRun.completedAt) }}
              </dd>
            </div>
          </dl>

          <div v-if="selectedRun.lastError" class="alert alert-error">
            <strong>Last Error:</strong> {{ selectedRun.lastError }}
          </div>

          <h3>Execution Timeline</h3>
          <div v-if="chronologicalSteps.length === 0" class="muted">
            No step records for this run yet.
          </div>
          <ol v-else class="step-timeline">
            <li v-for="step in chronologicalSteps" :key="step.id" class="step-item">
              <div class="step-header">
                <div class="step-title">
                  <strong>{{ formatNodeType(step.nodeType) }}</strong>
                  <span class="mono muted">{{ step.nodeId }}</span>
                </div>
                <div class="step-meta">
                  <span class="muted">
                    {{ formatDuration(step.startedAt, step.completedAt) }}
                  </span>
                  <span :class="['badge', statusBadgeClass(step.status)]">
                    {{ formatStatusLabel(step.status) }}
                  </span>
                </div>
              </div>

              <div v-if="step.actorId" class="step-sub muted">
                Actor: <span class="mono">{{ step.actorId }}</span>
              </div>

              <div v-if="step.error" class="alert alert-error step-error">
                {{ step.error }}
              </div>

              <details class="step-payload">
                <summary>Input JSON</summary>
                <pre>{{ formatJson(step.input) }}</pre>
              </details>
              <details class="step-payload" :open="step.status === 'failed'">
                <summary>Output JSON</summary>
                <pre>{{ formatJson(step.output) }}</pre>
              </details>
            </li>
          </ol>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.85em;
}

.row-selected {
  background: rgba(59, 130, 246, 0.06);
}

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

.badge-failed {
  background: rgba(239, 68, 68, 0.14);
  color: #b91c1c;
}

.inspector-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  justify-content: flex-end;
  z-index: 50;
}

.inspector-drawer {
  width: min(680px, 100vw);
  height: 100vh;
  overflow-y: auto;
  border-radius: 0;
  margin: 0;
  padding: 1.25rem;
}

.inspector-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 1rem;
}

.inspector-header h2 {
  margin: 0 0 0.25rem;
}

.inspector-actions {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.run-meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 0.75rem 1rem;
  margin: 0 0 1rem;
}

.run-meta dt {
  font-size: 0.78rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #64748b;
  margin-bottom: 0.15rem;
}

.run-meta dd {
  margin: 0;
}

.step-timeline {
  list-style: none;
  padding: 0;
  margin: 0.75rem 0 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.step-item {
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 8px;
  padding: 0.75rem;
}

.step-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.step-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.step-meta {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.step-sub {
  margin-top: 0.35rem;
  font-size: 0.85rem;
}

.step-error {
  margin-top: 0.5rem;
  white-space: pre-wrap;
  word-break: break-word;
}

.step-payload {
  margin-top: 0.5rem;
}

.step-payload summary {
  cursor: pointer;
  font-size: 0.85rem;
  color: #475569;
}

.step-payload pre {
  margin: 0.35rem 0 0;
  padding: 0.65rem;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.05);
  overflow-x: auto;
  font-size: 0.8rem;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
