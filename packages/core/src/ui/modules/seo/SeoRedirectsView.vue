<script setup lang="ts">
import { onMounted, reactive, ref } from "vue";
import { ApiError } from "../../api";
import {
  createRedirect,
  deleteRedirect,
  fetchRedirects,
  updateRedirect,
  type RedirectPagination,
  type RedirectRecord
} from "./api";

const STATUS_CODES = [301, 302, 307, 308] as const;

const loading = ref(true);
const submitting = ref(false);
const error = ref<string | null>(null);
const formError = ref<string | null>(null);
const notice = ref<string | null>(null);

const search = ref("");
const items = ref<RedirectRecord[]>([]);
const pagination = ref<RedirectPagination>({
  page: 1,
  perPage: 25,
  total: 0,
  totalPages: 1
});

const editingId = ref<string | null>(null);
const form = reactive({
  fromPath: "",
  toPath: "",
  statusCode: 301
});

function formatRedirectError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "REDIRECT_LOOP") {
      return `Redirect loop detected: ${err.message}`;
    }
    if (err.code === "REDIRECT_EXISTS") {
      return `Duplicate redirect: ${err.message}`;
    }
    if (err.code === "RESERVED_PATH") {
      return `Reserved path: ${err.message}`;
    }
    if (err.code === "INVALID_REDIRECT_TARGET") {
      return `Invalid target URL: ${err.message}`;
    }
    return err.message;
  }
  return "Request failed. Please try again.";
}

async function load(page = pagination.value.page): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    const res = await fetchRedirects({
      q: search.value,
      page,
      perPage: pagination.value.perPage
    });
    items.value = res.items;
    pagination.value = res.pagination;
  } catch (err) {
    error.value = formatRedirectError(err);
  } finally {
    loading.value = false;
  }
}

function resetForm(): void {
  editingId.value = null;
  form.fromPath = "";
  form.toPath = "";
  form.statusCode = 301;
  formError.value = null;
}

function startEdit(record: RedirectRecord): void {
  editingId.value = record.id;
  form.fromPath = record.fromPath;
  form.toPath = record.toPath;
  form.statusCode = record.statusCode;
  formError.value = null;
  notice.value = null;
}

async function submitForm(): Promise<void> {
  formError.value = null;
  notice.value = null;
  submitting.value = true;
  try {
    const payload = {
      fromPath: form.fromPath.trim(),
      toPath: form.toPath.trim(),
      statusCode: Number(form.statusCode)
    };
    if (editingId.value) {
      await updateRedirect(editingId.value, payload);
      notice.value = "Redirect updated.";
    } else {
      await createRedirect(payload);
      notice.value = "Redirect created.";
    }
    resetForm();
    await load(pagination.value.page);
  } catch (err) {
    formError.value = formatRedirectError(err);
  } finally {
    submitting.value = false;
  }
}

async function remove(record: RedirectRecord): Promise<void> {
  if (!window.confirm(`Delete redirect from "${record.fromPath}" to "${record.toPath}"?`)) {
    return;
  }
  error.value = null;
  notice.value = null;
  try {
    await deleteRedirect(record.id);
    if (editingId.value === record.id) {
      resetForm();
    }
    notice.value = "Redirect deleted.";
    const nextPage =
      items.value.length === 1 && pagination.value.page > 1
        ? pagination.value.page - 1
        : pagination.value.page;
    await load(nextPage);
  } catch (err) {
    error.value = formatRedirectError(err);
  }
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

onMounted(() => load(1));
</script>

<template>
  <div class="seo-redirects-view">
    <div class="page-header">
      <h1>SEO Redirects</h1>
      <p class="muted">
        Manage HTTP URL redirects (<code>301</code>, <code>302</code>, <code>307</code>,
        <code>308</code>) applied automatically on public requests.
      </p>
    </div>

    <div v-if="notice" class="alert alert-success" role="status">{{ notice }}</div>
    <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>

    <section class="card">
      <h2>{{ editingId ? "Edit Redirect" : "Create Redirect" }}</h2>
      <div v-if="formError" class="alert alert-error" role="alert">{{ formError }}</div>

      <form class="redirect-form" @submit.prevent="submitForm">
        <div class="form-row">
          <label for="redirect-from">From Path</label>
          <input
            id="redirect-from"
            v-model="form.fromPath"
            type="text"
            placeholder="/old-path"
            required
            :disabled="submitting"
          />
        </div>

        <div class="form-row">
          <label for="redirect-to">To Path or URL</label>
          <input
            id="redirect-to"
            v-model="form.toPath"
            type="text"
            placeholder="/new-path or https://example.com"
            required
            :disabled="submitting"
          />
        </div>

        <div class="form-row">
          <label for="redirect-status">Status Code</label>
          <select id="redirect-status" v-model.number="form.statusCode" :disabled="submitting">
            <option v-for="code in STATUS_CODES" :key="code" :value="code">
              {{ code }}
            </option>
          </select>
        </div>

        <div class="form-actions">
          <button type="submit" class="btn btn-primary" :disabled="submitting">
            {{ submitting ? "Saving…" : editingId ? "Update Redirect" : "Add Redirect" }}
          </button>
          <button
            v-if="editingId"
            type="button"
            class="btn"
            :disabled="submitting"
            @click="resetForm"
          >
            Cancel
          </button>
        </div>
      </form>
    </section>

    <section class="card">
      <div class="toolbar">
        <form class="search-form" @submit.prevent="load(1)">
          <input
            v-model="search"
            type="search"
            placeholder="Search from or to path…"
            aria-label="Search redirects"
          />
          <button type="submit" class="btn">Search</button>
        </form>
        <span class="muted">{{ pagination.total }} total</span>
      </div>

      <div v-if="loading" class="muted">Loading redirects…</div>
      <div v-else-if="items.length === 0" class="muted">No redirects found.</div>
      <table v-else class="table">
        <thead>
          <tr>
            <th>From</th>
            <th>To</th>
            <th>Status</th>
            <th>Created</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in items" :key="item.id">
            <td><code>{{ item.fromPath }}</code></td>
            <td><code>{{ item.toPath }}</code></td>
            <td>{{ item.statusCode }}</td>
            <td>{{ formatDate(item.createdAt) }}</td>
            <td class="actions-cell">
              <button type="button" class="btn btn-sm" @click="startEdit(item)">Edit</button>
              <button
                type="button"
                class="btn btn-sm btn-danger"
                @click="remove(item)"
              >
                Delete
              </button>
            </td>
          </tr>
        </tbody>
      </table>

      <div v-if="pagination.totalPages > 1" class="pagination">
        <button
          type="button"
          class="btn btn-sm"
          :disabled="pagination.page <= 1 || loading"
          @click="load(pagination.page - 1)"
        >
          Previous
        </button>
        <span class="muted">Page {{ pagination.page }} of {{ pagination.totalPages }}</span>
        <button
          type="button"
          class="btn btn-sm"
          :disabled="pagination.page >= pagination.totalPages || loading"
          @click="load(pagination.page + 1)"
        >
          Next
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.seo-redirects-view {
  display: grid;
  gap: 1.25rem;
}

.redirect-form {
  display: grid;
  grid-template-columns: 1fr 1fr 120px auto;
  gap: 0.75rem;
  align-items: end;
}

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  margin-bottom: 1rem;
}

.search-form {
  display: flex;
  gap: 0.5rem;
}

.actions-cell {
  display: flex;
  gap: 0.5rem;
}

.pagination {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 1rem;
}

.alert {
  padding: 0.75rem 1rem;
  border-radius: 6px;
  margin-bottom: 0.75rem;
}

.alert-error {
  background: #fef2f2;
  color: #991b1b;
  border: 1px solid #fecaca;
}

.alert-success {
  background: #f0fdf4;
  color: #166534;
  border: 1px solid #bbf7d0;
}

@media (max-width: 900px) {
  .redirect-form {
    grid-template-columns: 1fr;
  }
}
</style>
