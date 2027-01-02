<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch, ApiError } from "../api";
import { isAdminOrEditor } from "../auth";
import AsyncEntityPicker, { type EntityPickerItem } from "../components/AsyncEntityPicker.vue";
import PaginationBar from "../components/PaginationBar.vue";
import { metaState } from "../meta";
import { getEnabledTermEditorPanels } from "../modules";
import MultiLangTermPanel from "../multilang/MultiLangTermPanel.vue";

interface TermItem {
  id: string;
  taxonomy: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  coverMediaId: string | null;
  updatedAt?: string;
}

interface MediaItem {
  id: string;
  path: string;
  url?: string;
  alt: string;
  mimeType?: string;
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

function formatDate(value?: string): string {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString();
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
const query = ref(typeof route.query.q === "string" ? route.query.q : "");
const pagination = ref<PaginationMeta>({
  page: parsePositiveInt(route.query.page, 1),
  perPage: parsePerPage(route.query.perPage),
  total: 0,
  totalPages: 1
});
const terms = ref<TermItem[]>([]);
const loading = ref(false);
const error = ref("");
const success = ref("");
const syncingRoute = ref(false);

const editingId = ref<string | null>(null);
const name = ref("");
const slug = ref("");
const description = ref("");
const hasParent = ref(false);
const parentId = ref("");
const coverMediaId = ref("");

const canMutate = computed(() => isAdminOrEditor());
const termEditorPanels = computed(() => getEnabledTermEditorPanels());
const excludedParentIds = computed(() => (editingId.value ? [editingId.value] : []));

async function fetchParentTerms(q: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams();
  params.set("taxonomy", activeTaxonomy.value);
  params.set("perPage", "20");
  if (q) params.set("q", q);
  const res = await apiFetch<{ items: TermItem[] }>(`/api/admin/terms?${params.toString()}`);
  return (res.items ?? []).map((t) => ({
    id: t.id,
    label: t.name,
    sublabel: t.slug
  }));
}

async function hydrateParentTerm(id: string): Promise<EntityPickerItem | null> {
  try {
    const t = await apiFetch<TermItem>(`/api/admin/terms/${id}`);
    return { id: t.id, label: t.name, sublabel: t.slug };
  } catch {
    return null;
  }
}

async function fetchCoverMedia(q: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams();
  params.set("perPage", "20");
  if (q) params.set("q", q);
  const res = await apiFetch<{ items: MediaItem[] }>(`/api/admin/media?${params.toString()}`);
  return (res.items ?? []).map((m) => ({
    id: m.id,
    label: m.alt || m.path,
    sublabel: m.mimeType,
    thumbnailUrl: m.mimeType?.startsWith("image/") ? m.url : undefined
  }));
}

async function hydrateCoverMedia(id: string): Promise<EntityPickerItem | null> {
  try {
    const m = await apiFetch<MediaItem>(`/api/admin/media/${id}`);
    return {
      id: m.id,
      label: m.alt || m.path,
      sublabel: m.mimeType,
      thumbnailUrl: m.mimeType?.startsWith("image/") ? m.url : undefined
    };
  } catch {
    return null;
  }
}

function buildRouteQuery(): Record<string, string> {
  const nextQuery: Record<string, string> = {
    taxonomy: activeTaxonomy.value,
    page: String(pagination.value.page),
    perPage: String(pagination.value.perPage)
  };
  if (query.value.trim()) nextQuery.q = query.value.trim();
  return nextQuery;
}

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

async function loadData() {
  loading.value = true;
  error.value = "";
  try {
    const params = new URLSearchParams();
    params.set("taxonomy", activeTaxonomy.value);
    if (query.value.trim()) params.set("q", query.value.trim());
    params.set("page", String(pagination.value.page));
    params.set("perPage", String(pagination.value.perPage));

    const termsData = await apiFetch<{ items: TermItem[]; pagination: PaginationMeta }>(
      `/api/admin/terms?${params.toString()}`
    );
    terms.value = termsData.items ?? [];
    if (termsData.pagination) {
      pagination.value = termsData.pagination;
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load terms";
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
    await router.replace({ path: "/terms", query: buildRouteQuery() });
  } finally {
    syncingRoute.value = false;
  }
  await loadData();
}

function onPageChange(nextPage: number) {
  pagination.value.page = nextPage;
  syncRouteAndLoad(false);
}

function onPerPageChange(nextPerPage: number) {
  pagination.value.perPage = nextPerPage;
  syncRouteAndLoad(true);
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
    if (terms.value.length === 1 && pagination.value.page > 1) {
      pagination.value.page -= 1;
      await syncRouteAndLoad(false);
    } else {
      await loadData();
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to delete term";
  }
}

function switchTaxonomy(tax: string) {
  if (tax === activeTaxonomy.value) return;
  activeTaxonomy.value = tax;
  resetForm();
  syncRouteAndLoad(true);
}

watch(
  () => route.query,
  (nextQuery) => {
    if (syncingRoute.value) return;
    const nextTax =
      typeof nextQuery.taxonomy === "string" && nextQuery.taxonomy
        ? nextQuery.taxonomy
        : defaultTaxonomy.value;
    const nextQ = typeof nextQuery.q === "string" ? nextQuery.q : "";
    const nextPage = parsePositiveInt(nextQuery.page, 1);
    const nextPerPage = parsePerPage(nextQuery.perPage);

    const taxChanged = nextTax !== activeTaxonomy.value;
    const filterChanged = taxChanged || nextQ !== query.value;
    const pageChanged =
      nextPage !== pagination.value.page || nextPerPage !== pagination.value.perPage;

    if (filterChanged || pageChanged) {
      activeTaxonomy.value = nextTax;
      query.value = nextQ;
      pagination.value.page = filterChanged && nextQuery.page === undefined ? 1 : nextPage;
      pagination.value.perPage = nextPerPage;
      if (taxChanged) resetForm();
      loadData();
    }
  }
);

onMounted(loadData);

const formOpen = ref(true);
const listOpen = ref(true);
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

    <div :class="canMutate ? 'w3-split-grid' : ''">
      <section v-if="canMutate" class="card w3-section-card w3-split-left">
        <div class="w3-card-header" @click="formOpen = !formOpen">
          <span class="w3-card-title">
            {{ editingId ? "Edit Term" : `Add ${activeTaxonomyMeta?.label || activeTaxonomy}` }}
          </span>
          <button type="button" class="w3-collapse-btn" :aria-expanded="formOpen" aria-label="Toggle form">
            {{ formOpen ? "▴" : "▾" }}
          </button>
        </div>

        <div v-show="formOpen" class="w3-card-body">
          <form @submit.prevent="saveTerm">
            <div class="form-group">
              <label for="t-name">Name</label>
              <input id="t-name" v-model="name" type="text" required />
            </div>
            <div class="form-group">
              <label for="t-slug">Slug (optional)</label>
              <input id="t-slug" v-model="slug" type="text" placeholder="auto-generated" />
            </div>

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
              <div v-if="hasParent" style="margin-top: 0.5rem;">
                <AsyncEntityPicker
                  v-model="parentId"
                  input-id="t-parent"
                  :fetch-items="fetchParentTerms"
                  :hydrate-item="hydrateParentTerm"
                  :exclude-ids="excludedParentIds"
                  placeholder="Search parent term..."
                  aria-label="Parent Term"
                />
              </div>
            </div>

            <div class="form-group">
              <label for="t-cover">Cover Media</label>
              <AsyncEntityPicker
                v-model="coverMediaId"
                input-id="t-cover"
                :fetch-items="fetchCoverMedia"
                :hydrate-item="hydrateCoverMedia"
                placeholder="Search cover media..."
                aria-label="Cover Media"
              />
            </div>

            <div class="form-group">
              <label for="t-desc">Description</label>
              <input id="t-desc" v-model="description" type="text" />
            </div>

            <div class="form-group">
              <label>Translations</label>
              <MultiLangTermPanel
                :term-id="editingId"
                :taxonomy="activeTaxonomy"
                :name="name"
                :slug="slug"
                :read-only="!canMutate"
              />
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
                {{ editingId ? "Update Term" : "Save" }}
              </button>
              <button v-if="editingId" type="button" class="btn" @click="resetForm">Cancel</button>
            </div>
          </form>
        </div>
      </section>

      <section class="card w3-section-card w3-split-right">
        <div class="w3-card-header" @click="listOpen = !listOpen">
          <span class="w3-card-title">
            {{ activeTaxonomyMeta?.pluralLabel || `${activeTaxonomy} List` }}
          </span>
          <button type="button" class="w3-collapse-btn" :aria-expanded="listOpen" aria-label="Toggle list">
            {{ listOpen ? "▴" : "▾" }}
          </button>
        </div>

        <div v-show="listOpen" class="w3-card-body">
          <form class="toolbar" @submit.prevent="syncRouteAndLoad(true)">
            <input v-model="query" type="search" placeholder="Search terms..." aria-label="Search terms" />
            <button type="submit" class="btn w3-btn-info">Search</button>
          </form>

          <div v-if="loading" class="muted">Loading terms...</div>
          <div v-else-if="terms.length === 0" class="muted">No terms found.</div>
          <div v-else class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Parent</th>
                  <th>Slug</th>
                  <th>Updated</th>
                  <th v-if="canMutate" style="text-align: right;">Actions</th>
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
                  <td class="muted">{{ formatDate(row.term.updatedAt) }}</td>
                  <td v-if="canMutate" style="text-align: right;">
                    <div class="actions" style="justify-content: flex-end;">
                      <button
                        type="button"
                        class="w3-action-btn w3-action-edit"
                        title="Edit"
                        :aria-label="`Edit ${row.term.name}`"
                        @click="editTerm(row.term)"
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        class="w3-action-btn w3-action-delete"
                        title="Delete"
                        :aria-label="`Delete ${row.term.name}`"
                        @click="deleteTerm(row.term)"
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
      </section>
    </div>
  </div>
</template>
