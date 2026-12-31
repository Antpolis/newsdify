<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch, ApiError } from "../api";
import { isAdminOrEditor } from "../auth";
import { metaState } from "../meta";
import { getEnabledTermEditorPanels } from "../modules";

interface TermItem {
  id: string;
  taxonomy: string;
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

const route = useRoute();
const router = useRouter();
const defaultTaxonomy = computed(() => metaState.taxonomies[0]?.name ?? "category");
const activeTaxonomy = ref(
  typeof route.query.taxonomy === "string" && route.query.taxonomy
    ? route.query.taxonomy
    : defaultTaxonomy.value
);
const activeTaxonomyMeta = computed(() =>
  metaState.taxonomies.find((t) => t.name === activeTaxonomy.value)
);
const terms = ref<TermItem[]>([]);
const allMedia = ref<MediaItem[]>([]);
const loading = ref(false);
const error = ref("");
const success = ref("");

const editingId = ref<string | null>(null);
const name = ref("");
const slug = ref("");
const description = ref("");
const parentId = ref("");
const coverMediaId = ref("");

const canMutate = computed(() => isAdminOrEditor());
const termEditorPanels = computed(() => getEnabledTermEditorPanels());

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
  parentId.value = "";
  coverMediaId.value = "";
}

function editTerm(term: TermItem) {
  editingId.value = term.id;
  name.value = term.name;
  slug.value = term.slug;
  description.value = term.description ?? "";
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
    parentId: parentId.value || null,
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

function switchTaxonomy(tax: string) {
  if (tax === activeTaxonomy.value) return;
  activeTaxonomy.value = tax;
  resetForm();
  router.replace({ path: "/terms", query: { taxonomy: tax } });
  loadData();
}

watch(
  () => route.query.taxonomy,
  (nextTax) => {
    const normalized =
      typeof nextTax === "string" && nextTax ? nextTax : defaultTaxonomy.value;
    if (normalized !== activeTaxonomy.value) {
      activeTaxonomy.value = normalized;
      resetForm();
      loadData();
    }
  }
);

onMounted(loadData);
</script>

<template>
  <div>
    <div class="page-header">
      <h1>Terms</h1>
    </div>

    <div class="tabs">
      <button
        v-for="tax in metaState.taxonomies"
        :key="tax.name"
        type="button"
        :class="['btn', activeTaxonomy === tax.name ? 'btn-primary' : '']"
        @click="switchTaxonomy(tax.name)"
      >
        {{ tax.pluralLabel || `${tax.label}s` }}
      </button>
    </div>

    <div v-if="error" class="alert alert-error">{{ error }}</div>
    <div v-if="success" class="alert alert-success">{{ success }}</div>
    <div v-if="!canMutate" class="alert alert-warn">
      Read-only view: only editors and admins can create, update, or delete terms.
    </div>

    <section v-if="canMutate" class="card">
      <h2 style="margin-top: 0; font-size: 1.1rem;">
        {{ editingId ? "Edit Term" : `New ${activeTaxonomyMeta?.label || activeTaxonomy}` }}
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
            <label for="t-parent">Parent Term</label>
            <select id="t-parent" v-model="parentId">
              <option value="">None</option>
              <option
                v-for="t in terms.filter((item) => item.id !== editingId)"
                :key="t.id"
                :value="t.id"
              >
                {{ t.name }}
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

        <div
          v-for="panel in termEditorPanels"
          :key="`${panel.moduleId}-${panel.id}`"
          class="form-group"
        >
          <label>{{ panel.title }}</label>
          <component
            :is="panel.component"
            :term-id="editingId"
            :taxonomy="activeTaxonomy"
            :name="name"
            :slug="slug"
            :read-only="!canMutate"
          />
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
              <th>Slug</th>
              <th>Description</th>
              <th v-if="canMutate">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="term in terms" :key="term.id">
              <td>{{ term.name }}</td>
              <td class="muted">{{ term.slug }}</td>
              <td class="muted">{{ term.description || "-" }}</td>
              <td v-if="canMutate">
                <div class="actions">
                  <button type="button" class="btn btn-sm" @click="editTerm(term)">Edit</button>
                  <button type="button" class="btn btn-sm btn-danger" @click="deleteTerm(term)">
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
