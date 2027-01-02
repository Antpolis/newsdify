<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ApiError } from "../../api";
import { isAdminOrEditor } from "../../auth";
import PaginationBar from "../../components/PaginationBar.vue";
import { metaState } from "../../meta";
import {
  fetchTriageQueue,
  submitTriageAction,
  type TriageQueueItem
} from "./api";

const VALID_PAGE_SIZE = [20, 50, 100];

const items = ref<TriageQueueItem[]>([]);
const selectedId = ref<string | null>(null);
const total = ref(0);
const page = ref(1);
const pageSize = ref(20);
const loading = ref(false);
const actionLoading = ref(false);
const error = ref("");
const notice = ref("");

const assignToInput = ref("");
const overrideContentType = ref("");
const overrideTitle = ref("");
const triageNotes = ref("");
const lastCreatedContentId = ref<string | null>(null);

const canAssign = computed(() => isAdminOrEditor());
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));

const selectedItem = computed(
  () => items.value.find((item) => item.id === selectedId.value) ?? null
);

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
}

function formatDateTime(value?: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

function safeHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function getEmail(item: TriageQueueItem): Record<string, unknown> {
  const ctx = asRecord(item.context);
  return asRecord(ctx.email ?? ctx.input ?? ctx);
}

function getAi(item: TriageQueueItem): Record<string, unknown> {
  const ctx = asRecord(item.context);
  return asRecord(ctx.ai ?? ctx.research);
}

function getAttachments(item: TriageQueueItem): Array<{ name: string; mediaId: string; url: string }> {
  const ctx = asRecord(item.context);
  const raw = ctx.attachments;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => asRecord(entry))
    .map((entry) => ({
      name: asString(entry.filename) || asString(entry.name) || asString(entry.mediaId) || "Attachment",
      mediaId: asString(entry.mediaId) || asString(entry.id),
      url: asString(entry.url)
    }))
    .filter((entry) => entry.name || entry.mediaId);
}

function getSkippedAttachments(item: TriageQueueItem): string[] {
  const ctx = asRecord(item.context);
  const raw = ctx.skippedAttachments;
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => {
    if (typeof entry === "string") return entry;
    const rec = asRecord(entry);
    const name = asString(rec.filename) || asString(rec.name) || "file";
    const reason = asString(rec.reason);
    return reason ? `${name}: ${reason}` : name;
  });
}

function getReferences(item: TriageQueueItem): string[] {
  const ai = getAi(item);
  const ctx = asRecord(item.context);
  const urls = [
    ...asStringList(ai.referenceUrls),
    ...asStringList(ai.references),
    ...asStringList(ctx.urls)
  ];
  return Array.from(new Set(urls));
}

function getDraftPreview(item: TriageQueueItem): string {
  const ai = getAi(item);
  return asString(ai.draft) || asString(ai.draftContent) || asString(ai.body);
}

function getItemSubject(item: TriageQueueItem): string {
  const email = getEmail(item);
  return asString(email.subject) || "(No subject)";
}

function getItemFrom(item: TriageQueueItem): string {
  const email = getEmail(item);
  return asString(email.from) || "-";
}

function selectItem(item: TriageQueueItem) {
  selectedId.value = item.id;
  assignToInput.value = item.assignedTo ?? "";
  overrideContentType.value = "";
  overrideTitle.value = "";
  triageNotes.value = "";
  notice.value = "";
  error.value = "";
}

async function loadQueue() {
  loading.value = true;
  error.value = "";
  try {
    const offset = (page.value - 1) * pageSize.value;
    const data = await fetchTriageQueue({ limit: pageSize.value, offset });
    items.value = data.items ?? [];
    total.value = data.total ?? 0;
    if (selectedId.value && !items.value.some((item) => item.id === selectedId.value)) {
      selectedId.value = items.value[0]?.id ?? null;
    } else if (!selectedId.value && items.value.length > 0) {
      selectItem(items.value[0]);
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load triage queue";
  } finally {
    loading.value = false;
  }
}

function onPageChange(nextPage: number) {
  page.value = nextPage;
  loadQueue();
}

function onPageSizeChange(nextPageSize: number) {
  pageSize.value = nextPageSize;
  page.value = 1;
  loadQueue();
}

async function runAction(
  action: "claim" | "assign" | "approve" | "discard"
) {
  const current = selectedItem.value;
  if (!current) return;

  actionLoading.value = true;
  error.value = "";
  notice.value = "";
  try {
    let updated: TriageQueueItem;
    if (action === "claim") {
      updated = await submitTriageAction(current.id, { action: "claim" });
      notice.value = "Item claimed.";
    } else if (action === "assign") {
      const target = assignToInput.value.trim();
      if (!target) {
        error.value = "Please enter a writer user ID.";
        return;
      }
      updated = await submitTriageAction(current.id, { action: "assign", assignedTo: target });
      notice.value = `Assigned to ${target}.`;
    } else if (action === "approve") {
      updated = await submitTriageAction(current.id, {
        action: "approve",
        contentType: overrideContentType.value.trim() || undefined,
        title: overrideTitle.value.trim() || undefined,
        notes: triageNotes.value.trim() || undefined
      });
      lastCreatedContentId.value = updated.contentId ?? null;
      notice.value = updated.contentId
        ? "Approved and draft article created."
        : "Approved and queued to continue workflow.";
    } else {
      updated = await submitTriageAction(current.id, {
        action: "discard",
        notes: triageNotes.value.trim() || undefined
      });
      notice.value = "Item discarded.";
    }

    await loadQueue();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : `Failed to ${action} triage item`;
  } finally {
    actionLoading.value = false;
  }
}

onMounted(loadQueue);
</script>

<template>
  <div>
    <div class="page-header">
      <h1>Triage Queue</h1>
      <button type="button" class="btn" :disabled="loading" @click="loadQueue">
        Refresh
      </button>
    </div>

    <div v-if="error" class="alert alert-error">{{ error }}</div>
    <div v-if="notice" class="alert alert-success">
      {{ notice }}
      <router-link
        v-if="lastCreatedContentId"
        :to="`/contents/${lastCreatedContentId}`"
        class="btn btn-sm"
        style="margin-left: 0.5rem"
      >
        Open Draft in Editor
      </router-link>
    </div>

    <div class="triage-layout">
      <div class="card">
        <div v-if="loading" class="muted">Loading triage queue...</div>
        <div v-else-if="items.length === 0" class="muted">
          No workflow runs are currently waiting for triage.
        </div>
        <div v-else class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Subject</th>
                <th>From</th>
                <th>Source</th>
                <th>Assigned</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in items"
                :key="item.id"
                :class="['triage-row', { selected: item.id === selectedId }]"
                @click="selectItem(item)"
              >
                <td>{{ getItemSubject(item) }}</td>
                <td class="muted">{{ getItemFrom(item) }}</td>
                <td>{{ item.triggerSource }}</td>
                <td class="muted">{{ item.assignedTo || item.claimedBy || "Unassigned" }}</td>
                <td class="muted">{{ formatDateTime(item.createdAt) }}</td>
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

      <div v-if="selectedItem" class="card triage-detail">
        <h2>{{ getItemSubject(selectedItem) }}</h2>
        <div class="detail-meta">
          <div><strong>From:</strong> {{ getItemFrom(selectedItem) }}</div>
          <div><strong>To:</strong> {{ asString(getEmail(selectedItem).to) || "-" }}</div>
          <div><strong>Status:</strong> {{ selectedItem.status }}</div>
          <div><strong>Assigned / Claimed:</strong> {{ selectedItem.assignedTo || selectedItem.claimedBy || "Unassigned" }}</div>
        </div>

        <section class="detail-section">
          <h3>Email Body</h3>
          <pre class="plain-text-box">{{ asString(getEmail(selectedItem).bodyText) || asString(getEmail(selectedItem).body) || "(Empty body)" }}</pre>
        </section>

        <section v-if="getAttachments(selectedItem).length > 0" class="detail-section">
          <h3>Attachments</h3>
          <ul class="detail-list">
            <li v-for="(att, idx) in getAttachments(selectedItem)" :key="`${att.mediaId}-${idx}`">
              <span>{{ att.name }}</span>
              <span v-if="att.mediaId" class="muted"> ({{ att.mediaId }})</span>
            </li>
          </ul>
        </section>

        <section v-if="getSkippedAttachments(selectedItem).length > 0" class="detail-section">
          <h3>Skipped Attachments</h3>
          <div class="alert alert-error">
            <ul class="detail-list">
              <li v-for="(warn, idx) in getSkippedAttachments(selectedItem)" :key="idx">
                {{ warn }}
              </li>
            </ul>
          </div>
        </section>

        <section v-if="asString(getAi(selectedItem).summary)" class="detail-section">
          <h3>AI Research Summary</h3>
          <pre class="plain-text-box">{{ asString(getAi(selectedItem).summary) }}</pre>
        </section>

        <section v-if="getReferences(selectedItem).length > 0" class="detail-section">
          <h3>Reference URLs</h3>
          <ul class="detail-list">
            <li v-for="(refUrl, idx) in getReferences(selectedItem)" :key="idx">
              <a
                v-if="safeHref(refUrl)"
                :href="safeHref(refUrl)!"
                target="_blank"
                rel="noopener noreferrer"
              >{{ refUrl }}</a>
              <span v-else>{{ refUrl }}</span>
            </li>
          </ul>
        </section>

        <section v-if="getDraftPreview(selectedItem)" class="detail-section">
          <h3>AI Draft Preview</h3>
          <pre class="plain-text-box">{{ getDraftPreview(selectedItem) }}</pre>
        </section>

        <section v-if="selectedItem.contentId" class="detail-section">
          <router-link :to="`/contents/${selectedItem.contentId}`" class="btn btn-primary">
            Open Created Draft
          </router-link>
        </section>

        <section class="detail-section actions-panel">
          <h3>Triage Actions</h3>

          <div class="action-row">
            <button
              type="button"
              class="btn"
              :disabled="actionLoading"
              @click="runAction('claim')"
            >
              Claim
            </button>
          </div>

          <div v-if="canAssign" class="action-row">
            <input
              v-model="assignToInput"
              type="text"
              placeholder="Writer user ID"
              aria-label="Writer user ID"
            />
            <button
              type="button"
              class="btn"
              :disabled="actionLoading"
              @click="runAction('assign')"
            >
              Assign to Writer
            </button>
          </div>

          <div class="override-grid">
            <label>
              Content Type Override
              <select v-model="overrideContentType">
                <option value="">Default</option>
                <option v-for="ct in metaState.contentTypes" :key="ct.name" :value="ct.name">
                  {{ ct.label }}
                </option>
              </select>
            </label>
            <label>
              Title Override
              <input v-model="overrideTitle" type="text" placeholder="Optional title override" />
            </label>
            <label>
              Notes
              <textarea v-model="triageNotes" rows="2" placeholder="Optional triage notes"></textarea>
            </label>
          </div>

          <div class="action-row">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="actionLoading"
              @click="runAction('approve')"
            >
              Approve &amp; Continue
            </button>
            <button
              type="button"
              class="btn btn-danger"
              :disabled="actionLoading"
              @click="runAction('discard')"
            >
              Discard
            </button>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.triage-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 1rem;
  align-items: start;
}

.triage-row {
  cursor: pointer;
}

.triage-row.selected {
  background: rgba(59, 130, 246, 0.08);
}

.detail-meta {
  display: grid;
  gap: 0.25rem;
  font-size: 0.9rem;
  margin-bottom: 1rem;
}

.detail-section {
  margin-top: 1rem;
}

.detail-section h3 {
  font-size: 0.95rem;
  margin-bottom: 0.4rem;
}

.plain-text-box {
  white-space: pre-wrap;
  word-break: break-word;
  background: var(--bg-subtle, #f8fafc);
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: 6px;
  padding: 0.75rem;
  font-family: inherit;
  font-size: 0.9rem;
  max-height: 240px;
  overflow: auto;
}

.detail-list {
  margin: 0;
  padding-left: 1.25rem;
}

.actions-panel {
  border-top: 1px solid var(--border-color, #e2e8f0);
  padding-top: 1rem;
}

.action-row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  margin-bottom: 0.75rem;
  flex-wrap: wrap;
}

.override-grid {
  display: grid;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
}

.override-grid label {
  display: grid;
  gap: 0.25rem;
  font-size: 0.85rem;
}

@media (max-width: 1024px) {
  .triage-layout {
    grid-template-columns: 1fr;
  }
}
</style>
