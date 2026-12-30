<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { apiFetch, ApiError } from "../api";
import { authState } from "../auth";

interface UserItem {
  id: string;
  email: string;
  name: string;
  role: "admin" | "editor" | "author";
  createdAt?: string;
}

const users = ref<UserItem[]>([]);
const loading = ref(false);
const error = ref("");
const success = ref("");

const editingId = ref<string | null>(null);
const name = ref("");
const email = ref("");
const role = ref<"admin" | "editor" | "author">("author");
const password = ref("");

const isAdmin = computed(() => authState.user?.role === "admin");

async function loadUsers() {
  if (!isAdmin.value) return;
  loading.value = true;
  error.value = "";
  try {
    const data = await apiFetch<{ users: UserItem[] }>("/api/admin/users");
    users.value = data.users ?? [];
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load users";
  } finally {
    loading.value = false;
  }
}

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
    await loadUsers();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to delete user";
  }
}

function formatDate(value?: string): string {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString();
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

      <section class="card">
        <h2 style="margin-top: 0; font-size: 1.1rem;">
          {{ editingId ? "Edit User" : "New User" }}
        </h2>
        <form @submit.prevent="saveUser">
          <div class="form-row">
            <div class="form-group">
              <label for="u-name">Name</label>
              <input id="u-name" v-model="name" type="text" required />
            </div>
            <div class="form-group">
              <label for="u-email">Email</label>
              <input id="u-email" v-model="email" type="email" required />
            </div>
          </div>

          <div class="form-row">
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
          </div>

          <div class="actions">
            <button type="submit" class="btn btn-primary">
              {{ editingId ? "Update User" : "Create User" }}
            </button>
            <button v-if="editingId" type="button" class="btn" @click="resetForm">Cancel</button>
          </div>
        </form>
      </section>

      <section class="card">
        <div v-if="loading" class="muted">Loading users...</div>
        <div v-else-if="users.length === 0" class="muted">No users found.</div>
        <div v-else class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="user in users" :key="user.id">
                <td>{{ user.name }}</td>
                <td class="muted">{{ user.email }}</td>
                <td>{{ user.role }}</td>
                <td class="muted">{{ formatDate(user.createdAt) }}</td>
                <td>
                  <div class="actions">
                    <button type="button" class="btn btn-sm" @click="editUser(user)">Edit</button>
                    <button type="button" class="btn btn-sm btn-danger" @click="deleteUser(user)">
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
