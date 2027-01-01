<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { apiFetch, ApiError } from "../api";
import { isAdminOrEditor } from "../auth";

interface TermItem {
  id: string;
  taxonomy: "category" | "tag";
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  coverMediaId: string | null;
}

interface MediaItem {
  id: string;
  path: string;
  alt: string;
}

const activeTaxonomy = ref<"category" | "tag">("category");
const terms = ref<TermItem[]>([]);
const allMedia = ref<MediaItem[]>([]);
const loading = ref(false);
const error = ref("");
const success = ref("");

const editingId = ref<string | null>(null);
const name = ref("");
const slug = ref("");
const description = ref("");
const hasParent = ref(false);
const parentId = ref("");
const coverMediaId = ref("");

const canMutate = computed(() => isAdminOrEditor());

interface HierarchicalTerm {
  term: TermItem;
  depth: number;
  parentName: string | null;
}

const hierarchicalTerms = computed<HierarchicalTerm[]>(() => {
  const byId = new Map<string, TermItem>();
  const childrenByParent = new Map<string | null, TermItem[]>();

  for (const t of terms.value) {
    byId.set(t.id, t);
  }

  for (const t of terms.value) {
    const key = t.parentId && byId.has(t.parentId) && t.parentId !== t.id ? t.parentId : null;
    const list = childrenByParent.get(key) ?? [];
    list.push(t);
    childrenByParent.set(key, list);
  }

  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name));
  }

  const result: HierarchicalTerm[] = [];
  const visited = new Set<string>();

  function visit(parentKey: string | null, depth: number) {
    for (const child of childrenByParent.get(parentKey) ?? []) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      const parent = child.parentId ? byId.get(child.parentId) : undefined;
      result.push({
        term: child,
        depth,
        parentName: parent ? parent.name : null
      });
      visit(child.id, depth + 1);
    }
  }

  visit(null, 0);

  // Append any cyclic orphans safely at root depth
  for (const t of terms.value) {
    if (!visited.has(t.id)) {
      const parent = t.parentId ? byId.get(t.parentId) : undefined;
      result.push({ term: t, depth: 0, parentName: parent ? parent.name : null });
    }
  }

  return result;
});

const excludedParentIds = computed<Set<string>>(() => {
  const excluded = new Set<string>();
  if (!editingId.value) return excluded;
  excluded.add(editingId.value);
  let added = true;
  while (added) {
    added = false;
    for (const t of terms.value) {
      if (t.parentId && excluded.has(t.parentId) && !excluded.has(t.id)) {
        excluded.add(t.id);
        added = true;
      }
    }
  }
  return excluded;
});

const availableParentOptions = computed<HierarchicalTerm[]>(() =>
  hierarchicalTerms.value.filter((item) => !excludedParentIds.value.has(item.term.id))
);

async function loadData() {
  loading.value = true;
  error.value = "";
  try {
    const [termsData, mediaData] = await Promise.all([
      apiFetch<{ terms: TermItem[] }>(`/api/admin/terms?taxonomy=${activeTaxonomy.value}`),
      apiFetch<{ items: MediaItem[] }>("/api/admin/media")
    ]);
    terms.value = termsData.terms ?? [];
    allMedia.value = mediaData.items ?? [];
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load terms";
  } finally {
    loading.value = false;
  }
}

function resetForm() {
  editingId.value = null;
  name.value = "";
  slug.value = "";
  description.value = "";
  hasParent.value = false;
  parentId.value = "";
  coverMediaId.value = "";
}

function editTerm(term: TermItem) {
  editingId.value = term.id;
  name.value = term.name;
  slug.value = term.slug;
  description.value = term.description ?? "";
  hasParent.value = Boolean(term.parentId);
  parentId.value = term.parentId ?? "";
  coverMediaId.value = term.coverMediaId ?? "";
}

async function saveTerm() {
  if (!canMutate.value) return;
  error.value = "";
  success.value = "";
  const payload = {
    taxonomy: activeTaxonomy.value,
    name: name.value.trim(),
    slug: slug.value.trim() || undefined,
    description: description.value.trim() || null,
    parentId: hasParent.value && parentId.value ? parentId.value : null,
    coverMediaId: coverMediaId.value || null
  };

  try {
    if (editingId.value) {
      await apiFetch(`/api/admin/terms/${editingId.value}`, {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      success.value = "Term updated.";
    } else {
      await apiFetch("/api/admin/terms", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      success.value = "Term created.";
    }
    resetForm();
    await loadData();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to save term";
  }
}

async function deleteTerm(term: TermItem) {
  if (!canMutate.value) return;
  if (!window.confirm(`Delete term "${term.name}"?`)) return;
  error.value = "";
  success.value = "";
  try {
    await apiFetch(`/api/admin/terms/${term.id}`, { method: "DELETE" });
    if (editingId.value === term.id) resetForm();
    success.value = "Term deleted.";
    await loadData();
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to delete term";
  }
}

function switchTaxonomy(tax: "category" | "tag") {
  activeTaxonomy.value = tax;
  resetForm();
  loadData();
}

onMounted(loadData);
</script>

<template>
  <div>
    <div class="page-header">
      <h1>Terms</h1>
    </div>

    <div class="tabs">
      <button
        type="button"
        :class="['btn', activeTaxonomy === 'category' ? 'btn-primary' : '']"
        @click="switchTaxonomy('category')"
      >
        Categories
      </button>
      <button
        type="button"
        :class="['btn', activeTaxonomy === 'tag' ? 'btn-primary' : '']"
        @click="switchTaxonomy('tag')"
      >
        Tags
      </button>
    </div>

    <div v-if="error" class="alert alert-error">{{ error }}</div>
    <div v-if="success" class="alert alert-success">{{ success }}</div>
    <div v-if="!canMutate" class="alert alert-warn">
      Read-only view: only editors and admins can create, update, or delete terms.
    </div>

    <section v-if="canMutate" class="card">
      <h2 style="margin-top: 0; font-size: 1.1rem;">
        {{ editingId ? "Edit Term" : `New ${activeTaxonomy === "category" ? "Category" : "Tag"}` }}
      </h2>
      <form @submit.prevent="saveTerm">
        <div class="form-row">
          <div class="form-group">
            <label for="t-name">Name</label>
            <input id="t-name" v-model="name" type="text" required />
          </div>
          <div class="form-group">
            <label for="t-slug">Slug (optional)</label>
            <input id="t-slug" v-model="slug" type="text" placeholder="auto-generated" />
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label style="display: flex; align-items: center; gap: 0.5rem; cursor: pointer;">
              <input
                id="t-has-parent"
                v-model="hasParent"
                type="checkbox"
                @change="if (!hasParent) parentId = '';"
              />
              <span>Hierarchical (has parent term)</span>
            </label>
            <select
              v-if="hasParent"
              id="t-parent"
              v-model="parentId"
              style="margin-top: 0.5rem;"
            >
              <option value="">Select parent term...</option>
              <option
                v-for="item in availableParentOptions"
                :key="item.term.id"
                :value="item.term.id"
              >
                {{ `${"— ".repeat(item.depth)}${item.term.name}` }}
              </option>
            </select>
          </div>
          <div class="form-group">
            <label for="t-cover">Cover Media</label>
            <select id="t-cover" v-model="coverMediaId">
              <option value="">None</option>
              <option v-for="m in allMedia" :key="m.id" :value="m.id">
                {{ m.alt || m.path }}
              </option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label for="t-desc">Description</label>
          <input id="t-desc" v-model="description" type="text" />
        </div>

        <div class="actions">
          <button type="submit" class="btn btn-primary">
            {{ editingId ? "Update Term" : "Create Term" }}
          </button>
          <button v-if="editingId" type="button" class="btn" @click="resetForm">Cancel</button>
        </div>
      </form>
    </section>

    <section class="card">
      <div v-if="loading" class="muted">Loading terms...</div>
      <div v-else-if="terms.length === 0" class="muted">No terms found.</div>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Parent</th>
              <th>Slug</th>
              <th>Description</th>
              <th v-if="canMutate">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in hierarchicalTerms" :key="row.term.id">
              <td :style="{ paddingLeft: `${0.75 + row.depth * 1.25}rem` }">
                <span v-if="row.depth > 0" class="muted">{{ "— ".repeat(row.depth) }}</span>
                {{ row.term.name }}
              </td>
              <td class="muted">{{ row.parentName || "-" }}</td>
              <td class="muted">{{ row.term.slug }}</td>
              <td class="muted">{{ row.term.description || "-" }}</td>
              <td v-if="canMutate">
                <div class="actions">
                  <button type="button" class="btn btn-sm" @click="editTerm(row.term)">Edit</button>
                  <button
                    type="button"
                    class="btn btn-sm btn-danger"
                    @click="deleteTerm(row.term)"
                  >
                    Delete
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
