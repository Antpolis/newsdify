<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { apiFetch, ApiError } from "../../api";
import AsyncEntityPicker, {
  type EntityPickerItem
} from "../../components/AsyncEntityPicker.vue";
import {
  addWorkflowComment,
  addWorkflowMediaReference,
  addWorkflowUrlReference,
  approveWorkflowReview,
  deleteWorkflowReference,
  fetchWorkflowAuditTrail,
  fetchWorkflowComments,
  fetchWorkflowReferences,
  fetchWorkflowReviewSummary,
  publishWorkflowContent,
  requestWorkflowChanges,
  resolveWorkflowComment,
  scheduleWorkflowContent,
  submitWorkflowReview,
  type WorkflowAuditEntry,
  type WorkflowCommentItem,
  type WorkflowReferenceItem,
  type WorkflowReviewSummary
} from "./api";

const props = withDefaults(
  defineProps<{
    contentId?: string;
    type?: string;
    title?: string;
    slug?: string;
    readOnly?: boolean;
  }>(),
  {
    contentId: "",
    type: "",
    title: "",
    slug: "",
    readOnly: false
  }
);

interface MediaSearchItem {
  id: string;
  path: string;
  url: string;
  alt: string;
  mimeType: string;
}

const loading = ref(false);
const acting = ref(false);
const error = ref("");
const success = ref("");

const summary = ref<WorkflowReviewSummary | null>(null);
const comments = ref<WorkflowCommentItem[]>([]);
const references = ref<WorkflowReferenceItem[]>([]);
const auditItems = ref<WorkflowAuditEntry[]>([]);

// Review action inputs
const showRequestChangesForm = ref(false);
const requestChangesComment = ref("");
const showScheduleForm = ref(false);
const scheduleAtInput = ref("");

// Comment inputs
const newCommentBody = ref("");
const replyingToId = ref<string | null>(null);
const replyBody = ref("");

// Reference inputs
const refUrl = ref("");
const refUrlTitle = ref("");
const refUrlNote = ref("");
const refMediaId = ref("");
const refMediaTitle = ref("");
const refMediaNote = ref("");

const canSubmit = computed(() => summary.value?.allowedActions.includes("submit") ?? false);
const canApprove = computed(() => summary.value?.allowedActions.includes("approve") ?? false);
const canRequestChanges = computed(
  () => summary.value?.allowedActions.includes("request-changes") ?? false
);
const canSchedule = computed(() => summary.value?.allowedActions.includes("schedule") ?? false);
const canPublish = computed(() => summary.value?.allowedActions.includes("publish") ?? false);

const topLevelComments = computed(() => comments.value.filter((c) => !c.parentId));

const repliesByParent = computed(() => {
  const map = new Map<string, WorkflowCommentItem[]>();
  for (const c of comments.value) {
    if (!c.parentId) continue;
    const list = map.get(c.parentId) ?? [];
    list.push(c);
    map.set(c.parentId, list);
  }
  return map;
});

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

function formatStatusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

function formatActor(entry: WorkflowAuditEntry): string {
  if (entry.actor.type === "system") return "System";
  return entry.actor.name || entry.actor.email || entry.actor.id || "Unknown user";
}

function formatMetadataSummary(metadata: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(metadata)) {
    if (value === null || value === undefined || value === "") continue;
    parts.push(`${key}: ${String(value)}`);
  }
  return parts.join(" · ");
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return `${err.message} (${err.status})`;
  }
  return err instanceof Error ? err.message : fallback;
}

async function fetchMediaOptions(query: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams();
  params.set("perPage", "20");
  if (query) params.set("q", query);
  const res = await apiFetch<{ items: MediaSearchItem[] }>(
    `/api/admin/media?${params.toString()}`
  );
  return (res.items ?? []).map((m) => ({
    id: m.id,
    label: m.alt || m.path,
    sublabel: m.mimeType,
    thumbnailUrl: m.mimeType.startsWith("image/") ? m.url : undefined
  }));
}

async function loadAll(): Promise<void> {
  if (!props.contentId) {
    summary.value = null;
    comments.value = [];
    references.value = [];
    auditItems.value = [];
    return;
  }

  loading.value = true;
  error.value = "";
  try {
    const [reviewRes, commentsRes, refsRes, auditRes] = await Promise.all([
      fetchWorkflowReviewSummary(props.contentId),
      fetchWorkflowComments(props.contentId),
      fetchWorkflowReferences(props.contentId),
      fetchWorkflowAuditTrail(props.contentId)
    ]);
    summary.value = reviewRes;
    comments.value = commentsRes.comments ?? [];
    references.value = refsRes.references ?? [];
    auditItems.value = auditRes.items ?? [];
  } catch (err) {
    error.value = extractErrorMessage(err, "Failed to load workflow panel");
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.contentId,
  () => {
    void loadAll();
  },
  { immediate: true }
);

async function runAction(action: () => Promise<string>): Promise<void> {
  acting.value = true;
  error.value = "";
  success.value = "";
  try {
    const message = await action();
    success.value = message;
    await loadAll();
  } catch (err) {
    error.value = extractErrorMessage(err, "Workflow action failed");
  } finally {
    acting.value = false;
  }
}

async function handleSubmit(): Promise<void> {
  if (!props.contentId) return;
  await runAction(async () => {
    await submitWorkflowReview(props.contentId);
    return "Submitted for review.";
  });
}

async function handleApprove(): Promise<void> {
  if (!props.contentId) return;
  await runAction(async () => {
    await approveWorkflowReview(props.contentId);
    return "Approval recorded.";
  });
}

async function handleRequestChanges(): Promise<void> {
  if (!props.contentId) return;
  const trimmed = requestChangesComment.value.trim();
  if (!trimmed) {
    error.value = "A comment is required when requesting changes.";
    return;
  }
  await runAction(async () => {
    await requestWorkflowChanges(props.contentId, trimmed);
    requestChangesComment.value = "";
    showRequestChangesForm.value = false;
    return "Changes requested.";
  });
}

async function handleSchedule(): Promise<void> {
  if (!props.contentId) return;
  const trimmed = scheduleAtInput.value.trim();
  if (!trimmed) {
    error.value = "Select a future date and time to schedule.";
    return;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    error.value = "Invalid schedule date/time.";
    return;
  }
  await runAction(async () => {
    await scheduleWorkflowContent(props.contentId, parsed.toISOString());
    scheduleAtInput.value = "";
    showScheduleForm.value = false;
    return "Content scheduled.";
  });
}

async function handlePublish(): Promise<void> {
  if (!props.contentId) return;
  await runAction(async () => {
    await publishWorkflowContent(props.contentId);
    return "Content published.";
  });
}

async function handleAddComment(parentId: string | null = null): Promise<void> {
  if (!props.contentId) return;
  const text = (parentId ? replyBody.value : newCommentBody.value).trim();
  if (!text) return;
  await runAction(async () => {
    await addWorkflowComment(props.contentId, text, parentId);
    if (parentId) {
      replyBody.value = "";
      replyingToId.value = null;
    } else {
      newCommentBody.value = "";
    }
    return "Comment added.";
  });
}

async function handleToggleResolve(comment: WorkflowCommentItem): Promise<void> {
  if (!props.contentId) return;
  const nextResolved = !comment.resolvedAt;
  await runAction(async () => {
    await resolveWorkflowComment(props.contentId, comment.id, nextResolved);
    return nextResolved ? "Comment resolved." : "Comment reopened.";
  });
}

async function handleAddUrlReference(): Promise<void> {
  if (!props.contentId) return;
  const url = refUrl.value.trim();
  if (!url) {
    error.value = "Enter an http:// or https:// reference URL.";
    return;
  }
  await runAction(async () => {
    await addWorkflowUrlReference(props.contentId, {
      url,
      title: refUrlTitle.value.trim() || undefined,
      note: refUrlNote.value.trim() || undefined
    });
    refUrl.value = "";
    refUrlTitle.value = "";
    refUrlNote.value = "";
    return "URL reference added.";
  });
}

async function handleAddMediaReference(): Promise<void> {
  if (!props.contentId || !refMediaId.value) return;
  await runAction(async () => {
    await addWorkflowMediaReference(props.contentId, {
      mediaId: refMediaId.value,
      title: refMediaTitle.value.trim() || undefined,
      note: refMediaNote.value.trim() || undefined
    });
    refMediaId.value = "";
    refMediaTitle.value = "";
    refMediaNote.value = "";
    return "Media reference attached.";
  });
}

async function handleDeleteReference(referenceId: string): Promise<void> {
  if (!props.contentId) return;
  await runAction(async () => {
    await deleteWorkflowReference(props.contentId, referenceId);
    return "Reference removed.";
  });
}
</script>

<template>
  <section class="wf-panel">
    <div v-if="!contentId" class="muted">
      Save this content first to enable editorial review, comments, references, and audit history.
    </div>

    <template v-else>
      <div v-if="error" class="alert alert-error">{{ error }}</div>
      <div v-if="success" class="alert alert-success">{{ success }}</div>

      <div v-if="loading && !summary" class="muted">Loading workflow details...</div>

      <template v-if="summary">
        <!-- Status & Action Bar -->
        <div class="wf-bar">
          <div class="wf-status-meta">
            <span class="wf-badge" :class="`wf-badge-${summary.status}`">
              {{ formatStatusLabel(summary.status) }}
            </span>
            <span class="wf-progress">
              Approvals: {{ summary.approvalCount }} / {{ summary.requiredApprovals }}
            </span>
            <span v-if="summary.cycleNumber > 0" class="muted">
              Cycle #{{ summary.cycleNumber }}
            </span>
          </div>

          <div class="wf-actions">
            <button
              v-if="canSubmit"
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="acting"
              @click="handleSubmit"
            >
              Submit for Review
            </button>
            <button
              v-if="canApprove"
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="acting"
              @click="handleApprove"
            >
              Approve
            </button>
            <button
              v-if="canRequestChanges"
              type="button"
              class="btn btn-sm"
              :disabled="acting"
              @click="showRequestChangesForm = !showRequestChangesForm"
            >
              Request Changes
            </button>
            <button
              v-if="canSchedule"
              type="button"
              class="btn btn-sm"
              :disabled="acting"
              @click="showScheduleForm = !showScheduleForm"
            >
              Schedule
            </button>
            <button
              v-if="canPublish"
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="acting"
              @click="handlePublish"
            >
              Publish
            </button>
          </div>
        </div>

        <div v-if="showRequestChangesForm && canRequestChanges" class="wf-inline-form">
          <textarea
            v-model="requestChangesComment"
            rows="3"
            placeholder="Explain the required changes (required)..."
            :disabled="acting"
          />
          <div class="wf-inline-actions">
            <button
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="acting"
              @click="handleRequestChanges"
            >
              Confirm Request Changes
            </button>
            <button
              type="button"
              class="btn btn-sm"
              :disabled="acting"
              @click="showRequestChangesForm = false"
            >
              Cancel
            </button>
          </div>
        </div>

        <div v-if="showScheduleForm && canSchedule" class="wf-inline-form">
          <label class="wf-sublabel" for="wf-schedule-at">Schedule Publish Date &amp; Time</label>
          <div class="wf-inline-actions">
            <input
              id="wf-schedule-at"
              v-model="scheduleAtInput"
              type="datetime-local"
              :disabled="acting"
            />
            <button
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="acting"
              @click="handleSchedule"
            >
              Confirm Schedule
            </button>
            <button
              type="button"
              class="btn btn-sm"
              :disabled="acting"
              @click="showScheduleForm = false"
            >
              Cancel
            </button>
          </div>
        </div>

        <!-- PR Comment Threads -->
        <div class="wf-section">
          <h4 class="wf-section-title">Review Comments ({{ comments.length }})</h4>

          <div v-if="topLevelComments.length === 0" class="muted wf-empty">
            No review comments yet.
          </div>

          <ul v-else class="wf-comment-list">
            <li
              v-for="comment in topLevelComments"
              :key="comment.id"
              class="wf-comment"
              :class="{ 'wf-comment-resolved': Boolean(comment.resolvedAt) }"
            >
              <div class="wf-comment-head">
                <span class="wf-comment-author">
                  {{ comment.author?.name || comment.author?.email || comment.authorId || "User" }}
                </span>
                <span v-if="comment.kind === 'changes_requested'" class="wf-kind-badge">
                  Changes requested
                </span>
                <span class="muted wf-time">{{ formatTimestamp(comment.createdAt) }}</span>
                <div class="wf-comment-controls">
                  <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="acting"
                    @click="replyingToId = replyingToId === comment.id ? null : comment.id"
                  >
                    Reply
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="acting"
                    @click="handleToggleResolve(comment)"
                  >
                    {{ comment.resolvedAt ? "Unresolve" : "Resolve" }}
                  </button>
                </div>
              </div>
              <p class="wf-comment-body">{{ comment.body }}</p>

              <ul
                v-if="(repliesByParent.get(comment.id) ?? []).length > 0"
                class="wf-reply-list"
              >
                <li
                  v-for="reply in repliesByParent.get(comment.id)"
                  :key="reply.id"
                  class="wf-reply"
                >
                  <div class="wf-comment-head">
                    <span class="wf-comment-author">
                      {{ reply.author?.name || reply.author?.email || reply.authorId || "User" }}
                    </span>
                    <span class="muted wf-time">{{ formatTimestamp(reply.createdAt) }}</span>
                  </div>
                  <p class="wf-comment-body">{{ reply.body }}</p>
                </li>
              </ul>

              <div v-if="replyingToId === comment.id" class="wf-inline-form wf-reply-form">
                <textarea
                  v-model="replyBody"
                  rows="2"
                  placeholder="Write a reply..."
                  :disabled="acting"
                />
                <div class="wf-inline-actions">
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    :disabled="acting || !replyBody.trim()"
                    @click="handleAddComment(comment.id)"
                  >
                    Post Reply
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    @click="replyingToId = null; replyBody = ''"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </li>
          </ul>

          <div class="wf-inline-form">
            <textarea
              v-model="newCommentBody"
              rows="2"
              placeholder="Add a review comment..."
              :disabled="acting"
            />
            <div class="wf-inline-actions">
              <button
                type="button"
                class="btn btn-sm"
                :disabled="acting || !newCommentBody.trim()"
                @click="handleAddComment(null)"
              >
                Add Comment
              </button>
            </div>
          </div>
        </div>

        <!-- Reference Materials -->
        <div class="wf-section">
          <h4 class="wf-section-title">Reference Materials ({{ references.length }})</h4>

          <div v-if="references.length === 0" class="muted wf-empty">
            No reference materials attached.
          </div>

          <ul v-else class="wf-ref-list">
            <li v-for="item in references" :key="item.id" class="wf-ref-item">
              <div class="wf-ref-info">
                <span class="wf-ref-kind">{{ item.kind === "url" ? "URL" : "Media" }}</span>
                <a
                  v-if="item.kind === 'url' && item.url"
                  :href="item.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="wf-ref-title"
                >
                  {{ item.title || item.url }}
                </a>
                <span v-else class="wf-ref-title">
                  {{ item.title || item.media?.alt || item.media?.path || item.mediaId }}
                </span>
                <span v-if="item.note" class="muted wf-ref-note">— {{ item.note }}</span>
              </div>
              <button
                type="button"
                class="btn btn-sm btn-danger"
                :disabled="acting"
                @click="handleDeleteReference(item.id)"
              >
                Remove
              </button>
            </li>
          </ul>

          <div class="wf-ref-forms">
            <div class="wf-ref-form-row">
              <input
                v-model="refUrl"
                type="url"
                placeholder="https://example.com/source"
                :disabled="acting"
              />
              <input
                v-model="refUrlTitle"
                type="text"
                placeholder="Title (optional)"
                :disabled="acting"
              />
              <input
                v-model="refUrlNote"
                type="text"
                placeholder="Note (optional)"
                :disabled="acting"
              />
              <button
                type="button"
                class="btn btn-sm"
                :disabled="acting || !refUrl.trim()"
                @click="handleAddUrlReference"
              >
                Add URL
              </button>
            </div>

            <div class="wf-ref-form-row">
              <div class="wf-picker-wrap">
                <AsyncEntityPicker
                  v-model="refMediaId"
                  :fetch-items="fetchMediaOptions"
                  placeholder="Search Media Library..."
                  aria-label="Reference Media Asset"
                  :disabled="acting"
                />
              </div>
              <input
                v-model="refMediaTitle"
                type="text"
                placeholder="Title (optional)"
                :disabled="acting"
              />
              <input
                v-model="refMediaNote"
                type="text"
                placeholder="Note (optional)"
                :disabled="acting"
              />
              <button
                type="button"
                class="btn btn-sm"
                :disabled="acting || !refMediaId"
                @click="handleAddMediaReference"
              >
                Attach Media
              </button>
            </div>
          </div>
        </div>

        <!-- Read-only Audit Trail Timeline -->
        <div class="wf-section">
          <h4 class="wf-section-title">Audit Trail ({{ auditItems.length }})</h4>

          <div v-if="auditItems.length === 0" class="muted wf-empty">
            No audit events recorded yet.
          </div>

          <ol v-else class="wf-audit-list">
            <li v-for="entry in auditItems" :key="entry.id" class="wf-audit-item">
              <div class="wf-audit-head">
                <span class="wf-audit-action">{{ entry.action }}</span>
                <span v-if="entry.fromStatus || entry.toStatus" class="wf-audit-transition">
                  {{ entry.fromStatus ?? "—" }} &rarr; {{ entry.toStatus ?? "—" }}
                </span>
                <span class="muted wf-time">{{ formatTimestamp(entry.createdAt) }}</span>
              </div>
              <div class="wf-audit-meta muted">
                Actor: {{ formatActor(entry) }}
                <template v-if="formatMetadataSummary(entry.metadata)">
                  · {{ formatMetadataSummary(entry.metadata) }}
                </template>
              </div>
            </li>
          </ol>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.wf-panel {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 1rem;
  background: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.wf-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid #e2e8f0;
}

.wf-status-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.6rem;
}

.wf-badge {
  display: inline-block;
  padding: 0.2rem 0.6rem;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 600;
  text-transform: capitalize;
  background: #e2e8f0;
  color: #0f172a;
}

.wf-badge-in_review {
  background: #dbeafe;
  color: #1e40af;
}

.wf-badge-changes_requested {
  background: #fee2e2;
  color: #991b1b;
}

.wf-badge-approved,
.wf-badge-published {
  background: #dcfce7;
  color: #166534;
}

.wf-badge-scheduled {
  background: #fef3c7;
  color: #92400e;
}

.wf-progress {
  font-size: 0.85rem;
  font-weight: 500;
  color: #334155;
}

.wf-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.wf-section {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding-top: 0.5rem;
  border-top: 1px solid #e2e8f0;
}

.wf-section-title {
  margin: 0;
  font-size: 0.92rem;
  font-weight: 600;
  color: #0f172a;
}

.wf-empty {
  font-size: 0.85rem;
}

.wf-inline-form {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.wf-inline-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  align-items: center;
}

.wf-sublabel {
  font-size: 0.82rem;
  font-weight: 500;
  color: #334155;
}

.wf-comment-list,
.wf-reply-list,
.wf-ref-list,
.wf-audit-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.wf-comment {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 0.6rem 0.75rem;
}

.wf-comment-resolved {
  opacity: 0.7;
}

.wf-comment-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.25rem;
}

.wf-comment-author {
  font-weight: 600;
  font-size: 0.85rem;
}

.wf-kind-badge {
  font-size: 0.72rem;
  padding: 0.1rem 0.4rem;
  border-radius: 4px;
  background: #fee2e2;
  color: #991b1b;
  font-weight: 600;
}

.wf-time {
  font-size: 0.78rem;
}

.wf-comment-controls {
  margin-left: auto;
  display: flex;
  gap: 0.3rem;
}

.wf-comment-body {
  margin: 0;
  font-size: 0.88rem;
  white-space: pre-wrap;
  word-break: break-word;
}

.wf-reply-list {
  margin-top: 0.5rem;
  padding-left: 1rem;
  border-left: 2px solid #cbd5e1;
}

.wf-reply-form {
  margin-top: 0.5rem;
}

.wf-ref-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 0.45rem 0.65rem;
}

.wf-ref-info {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
}

.wf-ref-kind {
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  padding: 0.1rem 0.35rem;
  border-radius: 4px;
  background: #e2e8f0;
  color: #334155;
}

.wf-ref-title {
  font-size: 0.86rem;
  word-break: break-word;
}

.wf-ref-note {
  font-size: 0.82rem;
}

.wf-ref-forms {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.wf-ref-form-row {
  display: grid;
  grid-template-columns: minmax(180px, 2fr) minmax(120px, 1fr) minmax(120px, 1fr) auto;
  gap: 0.4rem;
  align-items: center;
}

.wf-picker-wrap {
  min-width: 0;
}

.wf-audit-item {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 0.45rem 0.65rem;
}

.wf-audit-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.wf-audit-action {
  font-size: 0.84rem;
  font-weight: 600;
}

.wf-audit-transition {
  font-size: 0.8rem;
  color: #334155;
}

.wf-audit-meta {
  font-size: 0.78rem;
  margin-top: 0.15rem;
}

@media (max-width: 720px) {
  .wf-ref-form-row {
    grid-template-columns: 1fr;
  }
}
</style>
