<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch, ApiError } from "../api";
import { authState } from "../auth";
import PaginationBar from "../components/PaginationBar.vue";

interface UserItem {
  id: string;
  email: string;
  name: string;
  role: "admin" | "editor" | "author";
  createdAt?: string;
  updatedAt?: string;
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

const route = useRoute();
const router = useRouter();
const users = ref<UserItem[]>([]);
const query = ref(typeof route.query.q === "string" ? route.query.q : "");
const pagination = ref<PaginationMeta>({
  page: parsePositiveInt(route.query.page, 1),
  perPage: parsePerPage(route.query.perPage),
  total: 0,
  totalPages: 1
});
const loading = ref(false);
const error = ref("");
const success = ref("");
const syncingRoute = ref(false);

const editingId = ref<string | null>(null);
const name = ref("");
const email = ref("");
const role = ref<"admin" | "editor" | "author">("author");
const password = ref("");

const isAdmin = computed(() => authState.user?.role === "admin");

function buildRouteQuery(): Record<string, string> {
  const nextQuery: Record<string, string> = {
    page: String(pagination.value.page),
    perPage: String(pagination.value.perPage)
  };
  if (query.value.trim()) nextQuery.q = query.value.trim();
  return nextQuery;
}

async function loadUsers() {
  if (!isAdmin.value) return;
  loading.value = true;
  error.value = "";
  try {
    const params = new URLSearchParams();
    if (query.value.trim()) params.set("q", query.value.trim());
    params.set("page", String(pagination.value.page));
    params.set("perPage", String(pagination.value.perPage));
    const data = await apiFetch<{ items: UserItem[]; pagination: PaginationMeta }>(
      `/api/admin/users?${params.toString()}`
    );
    users.value = data.items ?? [];
    if (data.pagination) {
      pagination.value = data.pagination;
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load users";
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
    await router.replace({ path: "/users", query: buildRouteQuery() });
  } finally {
    syncingRoute.value = false;
  }
  await loadUsers();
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
    const nextQ = typeof nextQuery.q === "string" ? nextQuery.q : "";
    const nextPage = parsePositiveInt(nextQuery.page, 1);
    const nextPerPage = parsePerPage(nextQuery.perPage);

    const filterChanged = nextQ !== query.value;
    const pageChanged =
      nextPage !== pagination.value.page || nextPerPage !== pagination.value.perPage;

    if (filterChanged || pageChanged) {
      query.value = nextQ;
      pagination.value.page = filterChanged && nextQuery.page === undefined ? 1 : nextPage;
      pagination.value.perPage = nextPerPage;
      loadUsers();
    }
  }
);

function resetForm() {
  editingId.value = null;
  name.value = "";
  email.value = "";
  role.value = "author";
  password.value = "";
}

function editUser(user: UserItem) {
  editingId.value = user.id;
  name.value = user.name;
  email.value = user.email;
  role.value = user.role;
  password.value = "";
  error.value = "";
  success.value = "";
}

async function saveUser() {
  if (!isAdmin.value) return;
  error.value = "";
  success.value = "";

  const payload: Record<string, string> = {
    name: name.value.trim(),
    email: email.value.trim(),
    role: role.value
  };
  if (password.value) {
    payload.password = password.value;
  }

  try {
    if (editingId.value) {
      await apiFetch(`/api/admin/users/${editingId.value}`, {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      success.value = "User updated.";
    } else {
      await apiFetch("/api/admin/users", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      success.value = "User created.";
    }
    resetForm();
    await loadUsers();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to save user";
  }
}

async function deleteUser(user: UserItem) {
  if (!isAdmin.value) return;
  if (!window.confirm(`Delete user "${user.email}"?`)) return;
  error.value = "";
  success.value = "";
  try {
    await apiFetch(`/api/admin/users/${user.id}`, { method: "DELETE" });
    if (editingId.value === user.id) resetForm();
    success.value = "User deleted.";
    if (users.value.length === 1 && pagination.value.page > 1) {
      pagination.value.page -= 1;
      await syncRouteAndLoad(false);
    } else {
      await loadUsers();
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to delete user";
  }
}

function formatDate(value?: string): string {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString();
}

import { W3Badge, W3Button, W3Card } from "../components/w3";

function roleBadgeVariant(userRole: string): "primary" | "info" | "neutral" {
  if (userRole === "admin") return "primary";
  if (userRole === "editor") return "info";
  return "neutral";
}

onMounted(loadUsers);
</script>

<template>
  <div>
    <div class="page-header">
      <h1>Users</h1>
    </div>

    <div v-if="!isAdmin" class="alert alert-warn">
      Admin access required: only administrators can manage users.
    </div>

    <template v-else>
      <div v-if="error" class="alert alert-error">{{ error }}</div>
      <div v-if="success" class="alert alert-success">{{ success }}</div>

      <div class="w3-split-grid">
        <W3Card
          :title="editingId ? 'Edit User' : 'Add User'"
          collapsible
          class="w3-split-left"
        >
          <form @submit.prevent="saveUser">
            <div class="form-group">
              <label for="u-name">Name</label>
              <input id="u-name" v-model="name" type="text" required />
            </div>
            <div class="form-group">
              <label for="u-email">Email</label>
              <input id="u-email" v-model="email" type="email" required />
            </div>
            <div class="form-group">
              <label for="u-role">Role</label>
              <select id="u-role" v-model="role">
                <option value="admin">Admin</option>
                <option value="editor">Editor</option>
                <option value="author">Author</option>
              </select>
            </div>
            <div class="form-group">
              <label for="u-password">
                {{ editingId ? "Password (leave blank to keep current)" : "Password" }}
              </label>
              <input
                id="u-password"
                v-model="password"
                type="password"
                :required="!editingId"
                autocomplete="new-password"
              />
            </div>

            <div class="actions">
              <W3Button type="submit" variant="primary">
                {{ editingId ? "Update User" : "Create User" }}
              </W3Button>
              <W3Button v-if="editingId" type="button" @click="resetForm">Cancel</W3Button>
            </div>
          </form>
        </W3Card>

        <W3Card title="Users List" collapsible class="w3-split-right">
          <form class="toolbar" @submit.prevent="syncRouteAndLoad(true)">
            <input v-model="query" type="search" placeholder="Search users..." aria-label="Search users" />
            <W3Button type="submit" variant="info">Search</W3Button>
          </form>

          <div v-if="loading" class="muted">Loading users...</div>
          <div v-else-if="users.length === 0" class="muted">No users found.</div>
          <div v-else class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Updated</th>
                  <th style="text-align: right;">Actions</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="user in users" :key="user.id">
                  <td>{{ user.name }}</td>
                  <td class="muted">{{ user.email }}</td>
                  <td>
                    <W3Badge :variant="roleBadgeVariant(user.role)">{{ user.role }}</W3Badge>
                  </td>
                  <td class="muted">{{ formatDate(user.updatedAt || user.createdAt) }}</td>
                  <td style="text-align: right;">
                    <div class="actions" style="justify-content: flex-end;">
                      <W3Button
                        variant="warning"
                        square
                        title="Edit"
                        :aria-label="`Edit ${user.name}`"
                        @click="editUser(user)"
                      >
                        ✎
                      </W3Button>
                      <W3Button
                        variant="danger"
                        square
                        title="Delete"
                        :aria-label="`Delete ${user.name}`"
                        @click="deleteUser(user)"
                      >
                        ✕
                      </W3Button>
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
        </W3Card>
      </div>
    </template>
  </div>
</template>
