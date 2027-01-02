<script setup lang="ts">
import { v7 as uuidv7 } from "uuid";
import { computed, onMounted, ref } from "vue";
import type {
  AdminMenuDto,
  MenuSummaryDto
} from "../../dto/menu.dto.ts";
import { ApiError, apiFetch } from "../api.ts";
import { authState } from "../auth.ts";
import type { EntityPickerItem } from "../components/AsyncEntityPicker.vue";
import MenuTreeItem from "../components/MenuTreeItem.vue";
import { useI18n } from "../i18n/index.ts";
import { getEnabledMenuEditorPanels } from "../modules/index.ts";
import MultiLangMenuPanel from "../multilang/MultiLangMenuPanel.vue";
import {
  appendRootItem,
  indentItem,
  MAX_MENU_DEPTH,
  moveItemDown,
  moveItemToTarget,
  moveItemUp,
  outdentItem,
  removeItemById,
  serializeMenuItems,
  slugifyMenuName,
  updateItemById,
  type EditableMenuItem,
  type MenuDropPosition
} from "../utils/menu-tree.ts";

interface MenuListResponse {
  items: MenuSummaryDto[];
  total: number;
  page: number;
  perPage: number;
}

interface MenuDetailResponse {
  menu: AdminMenuDto;
}

interface ContentListItem {
  id: string;
  title: string;
  slug: string;
  type: string;
  status: string;
}

interface TermListItem {
  id: string;
  name: string;
  slug: string;
  taxonomy: string;
}

const { t } = useI18n();
const menuEditorPanels = computed(() => getEnabledMenuEditorPanels());

const readOnly = computed(() => {
  const role = authState.user?.role;
  return role !== "admin" && role !== "editor";
});

// Top selector state
const menus = ref<MenuSummaryDto[]>([]);
const loadingList = ref(false);
const selectedMenuId = ref("");
const selectorCardOpen = ref(true);

// Left column accordion state
const leftPanelOpen = ref(true);
const contentBoxOpen = ref(true);
const termsBoxOpen = ref(false);
const linksBoxOpen = ref(true);

// Content picker (View All / Search + Checkboxes)
const contentTab = ref<"all" | "search">("all");
const allContents = ref<ContentListItem[]>([]);
const contentSearchQuery = ref("");
const selectedContentIds = ref<string[]>([]);
const loadingContents = ref(false);

// Terms picker (View All / Search + Checkboxes)
const termTab = ref<"all" | "search">("all");
const allTerms = ref<TermListItem[]>([]);
const termSearchQuery = ref("");
const selectedTermIds = ref<string[]>([]);
const loadingTerms = ref(false);

// Custom Links box
const customUrl = ref("");
const customLabel = ref("");
const addItemError = ref("");

// Editor state
const editingId = ref<string | null>(null);
const isCreating = ref(false);
const loadingMenu = ref(false);
const saving = ref(false);
const deleting = ref(false);
const errorMessage = ref("");
const successMessage = ref("");
const showAdvancedSettings = ref(false);

const name = ref("");
const slug = ref("");
const slugManuallyEdited = ref(false);
const description = ref("");
const lang = ref<string | null>(null);
const metadata = ref<Record<string, Record<string, unknown>>>({});
const items = ref<EditableMenuItem[]>([]);

// Drag & Drop state
const draggingId = ref<string | null>(null);

const showEditor = computed(() => isCreating.value || editingId.value !== null);

const filteredContents = computed(() => {
  const q = contentSearchQuery.value.trim().toLowerCase();
  if (contentTab.value === "all" || !q) return allContents.value;
  return allContents.value.filter(
    (c) => c.title.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q)
  );
});

const filteredTerms = computed(() => {
  const q = termSearchQuery.value.trim().toLowerCase();
  if (termTab.value === "all" || !q) return allTerms.value;
  return allTerms.value.filter(
    (term) => term.name.toLowerCase().includes(q) || term.slug.toLowerCase().includes(q)
  );
});

async function fetchMenuList(autoSelectFirst = false) {
  loadingList.value = true;
  errorMessage.value = "";
  try {
    const data = await apiFetch<MenuListResponse>("/api/admin/menus?page=1&perPage=100");
    menus.value = data.items ?? [];
    if (autoSelectFirst && !editingId.value && !isCreating.value && menus.value.length > 0) {
      selectedMenuId.value = menus.value[0].id;
      await selectMenu(menus.value[0].id);
    }
  } catch (err) {
    errorMessage.value = err instanceof ApiError ? err.message : "Failed to load menus";
  } finally {
    loadingList.value = false;
  }
}

async function loadInitialPickers() {
  loadingContents.value = true;
  loadingTerms.value = true;
  try {
    const [contentsRes, termsRes] = await Promise.all([
      apiFetch<{ items: ContentListItem[] }>("/api/admin/contents?perPage=50"),
      apiFetch<{ items: TermListItem[] }>("/api/admin/terms?perPage=50")
    ]);
    allContents.value = contentsRes.items ?? [];
    allTerms.value = termsRes.items ?? [];
  } catch {
    // Non-fatal; pickers can still be retried
  } finally {
    loadingContents.value = false;
    loadingTerms.value = false;
  }
}

async function selectMenu(id: string) {
  if (!id) return;
  loadingMenu.value = true;
  errorMessage.value = "";
  successMessage.value = "";
  isCreating.value = false;
  editingId.value = id;
  selectedMenuId.value = id;

  try {
    const data = await apiFetch<MenuDetailResponse>(`/api/admin/menus/${encodeURIComponent(id)}`);
    const menu = data.menu;
    name.value = menu.name;
    slug.value = menu.slug;
    slugManuallyEdited.value = true;
    description.value = menu.description ?? "";
    lang.value = menu.lang ?? null;
    metadata.value = menu.metadata ? structuredClone(menu.metadata) : {};
    items.value = (menu.items ?? []) as EditableMenuItem[];
  } catch (err) {
    errorMessage.value = err instanceof ApiError ? err.message : "Failed to load menu";
  } finally {
    loadingMenu.value = false;
  }
}

function handleSelectSubmit() {
  if (selectedMenuId.value) {
    selectMenu(selectedMenuId.value);
  }
}

function startCreateMenu() {
  editingId.value = null;
  selectedMenuId.value = "";
  isCreating.value = true;
  errorMessage.value = "";
  successMessage.value = "";
  name.value = "";
  slug.value = "";
  slugManuallyEdited.value = false;
  description.value = "";
  lang.value = null;
  metadata.value = {};
  items.value = [];
  addItemError.value = "";
}

function onNameInput() {
  if (isCreating.value && !slugManuallyEdited.value) {
    slug.value = slugifyMenuName(name.value);
  }
}

function onSlugInput() {
  slugManuallyEdited.value = true;
}

async function fetchContents(query: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams({ perPage: "20" });
  if (query) params.set("q", query);
  const res = await apiFetch<{ items: ContentListItem[] }>(
    `/api/admin/contents?${params.toString()}`
  );
  return (res.items ?? []).map((item) => ({
    id: item.id,
    label: item.title,
    sublabel: `${item.type} · /${item.slug} (${item.status})`
  }));
}

async function fetchTerms(query: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams({ perPage: "20" });
  if (query) params.set("q", query);
  const res = await apiFetch<{ items: TermListItem[] }>(`/api/admin/terms?${params.toString()}`);
  return (res.items ?? []).map((item) => ({
    id: item.id,
    label: item.name,
    sublabel: `${item.taxonomy} · /${item.slug}`
  }));
}

function selectAllContents() {
  selectedContentIds.value = filteredContents.value.map((c) => c.id);
}

function deselectAllContents() {
  selectedContentIds.value = [];
}

function addSelectedContentsToMenu() {
  if (!showEditor.value || readOnly.value || selectedContentIds.value.length === 0) return;
  addItemError.value = "";
  let next = items.value;
  for (const id of selectedContentIds.value) {
    const content = allContents.value.find((c) => c.id === id);
    if (!content) continue;
    next = appendRootItem(next, {
      id: uuidv7(),
      label: content.title,
      type: "content",
      entityId: content.id,
      entityTitle: content.title,
      entityStatus: "ok",
      target: "_self",
      children: []
    });
  }
  items.value = next;
  selectedContentIds.value = [];
}

function selectAllTerms() {
  selectedTermIds.value = filteredTerms.value.map((term) => term.id);
}

function deselectAllTerms() {
  selectedTermIds.value = [];
}

function addSelectedTermsToMenu() {
  if (!showEditor.value || readOnly.value || selectedTermIds.value.length === 0) return;
  addItemError.value = "";
  let next = items.value;
  for (const id of selectedTermIds.value) {
    const term = allTerms.value.find((tItem) => tItem.id === id);
    if (!term) continue;
    next = appendRootItem(next, {
      id: uuidv7(),
      label: term.name,
      type: "term",
      entityId: term.id,
      entityName: term.name,
      entityStatus: "ok",
      target: "_self",
      children: []
    });
  }
  items.value = next;
  selectedTermIds.value = [];
}

function addCustomLinkToMenu() {
  if (!showEditor.value || readOnly.value) return;
  addItemError.value = "";
  const url = customUrl.value.trim();
  const label = customLabel.value.trim();
  if (!url) {
    addItemError.value = "URL is required for custom links.";
    return;
  }
  if (!label) {
    addItemError.value = "Link Text is required for custom links.";
    return;
  }
  items.value = appendRootItem(items.value, {
    id: uuidv7(),
    label,
    type: "custom",
    url,
    target: "_self",
    children: []
  });
  customUrl.value = "";
  customLabel.value = "";
}

function handleMoveUp(id: string) {
  items.value = moveItemUp(items.value, id);
}

function handleMoveDown(id: string) {
  items.value = moveItemDown(items.value, id);
}

function handleIndent(id: string) {
  items.value = indentItem(items.value, id, MAX_MENU_DEPTH);
}

function handleOutdent(id: string) {
  items.value = outdentItem(items.value, id);
}

function handleRemoveItem(id: string) {
  items.value = removeItemById(items.value, id);
}

function handleUpdateItem(
  id: string,
  patch: Partial<Omit<EditableMenuItem, "id" | "children">>
) {
  items.value = updateItemById(items.value, id, patch);
}

function handleDragStart(id: string) {
  draggingId.value = id;
}

function handleDragEnd() {
  draggingId.value = null;
}

function handleDropItem(payload: {
  dragId: string;
  targetId: string;
  position: MenuDropPosition;
}) {
  items.value = moveItemToTarget(
    items.value,
    payload.dragId,
    payload.targetId,
    payload.position,
    MAX_MENU_DEPTH
  );
  draggingId.value = null;
}

async function handleSave() {
  if (readOnly.value || !showEditor.value) return;
  if (!name.value.trim()) {
    errorMessage.value = "Menu Name is required.";
    return;
  }
  if (!slug.value.trim()) {
    slug.value = slugifyMenuName(name.value);
  }

  saving.value = true;
  errorMessage.value = "";
  successMessage.value = "";

  const payload = {
    name: name.value.trim(),
    slug: slug.value.trim(),
    description: description.value.trim(),
    lang: lang.value,
    metadata: metadata.value,
    items: serializeMenuItems(items.value)
  };

  try {
    if (isCreating.value) {
      const res = await apiFetch<MenuDetailResponse>("/api/admin/menus", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      editingId.value = res.menu.id;
      selectedMenuId.value = res.menu.id;
      isCreating.value = false;
      items.value = (res.menu.items ?? []) as EditableMenuItem[];
      successMessage.value = "Menu created.";
    } else if (editingId.value) {
      const res = await apiFetch<MenuDetailResponse>(
        `/api/admin/menus/${encodeURIComponent(editingId.value)}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload)
        }
      );
      items.value = (res.menu.items ?? []) as EditableMenuItem[];
      successMessage.value = "Menu saved.";
    }
    await fetchMenuList();
  } catch (err) {
    errorMessage.value = err instanceof ApiError ? err.message : "Failed to save menu";
  } finally {
    saving.value = false;
  }
}

async function handleDelete() {
  if (readOnly.value || !editingId.value) return;
  if (typeof window !== "undefined" && !window.confirm(`Delete menu "${name.value}"?`)) {
    return;
  }

  deleting.value = true;
  errorMessage.value = "";
  successMessage.value = "";

  try {
    await apiFetch(`/api/admin/menus/${encodeURIComponent(editingId.value)}`, {
      method: "DELETE"
    });
    editingId.value = null;
    selectedMenuId.value = "";
    isCreating.value = false;
    items.value = [];
    successMessage.value = "Menu deleted.";
    await fetchMenuList(true);
  } catch (err) {
    errorMessage.value = err instanceof ApiError ? err.message : "Failed to delete menu";
  } finally {
    deleting.value = false;
  }
}

onMounted(() => {
  fetchMenuList(true);
  loadInitialPickers();
});
</script>

<template>
  <div class="w3-menus-page">
    <div v-if="errorMessage" class="alert alert-error" role="alert">{{ errorMessage }}</div>
    <div v-if="successMessage" class="alert alert-success" role="status">{{ successMessage }}</div>

    <!-- Top W3CRM Menu Selector Card -->
    <section class="card w3-section-card w3-menu-selector-card">
      <div class="w3-card-header w3-collapsible-header" @click="selectorCardOpen = !selectorCardOpen">
        <span class="w3-card-title">
          <svg class="w3-title-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <line x1="7" y1="9" x2="17" y2="9" />
            <line x1="7" y1="13" x2="17" y2="13" />
            <line x1="7" y1="17" x2="13" y2="17" />
          </svg>
          {{ t("menus.title") }}
        </span>
        <span class="w3-collapse-chevron" :class="{ open: selectorCardOpen }">▾</span>
      </div>

      <div v-show="selectorCardOpen" class="w3-card-body">
        <div class="w3-selector-row">
          <label for="select-menu-edit" class="w3-selector-label">
            Select a menu to edit: <span class="w3-required">*</span>
          </label>
          <select
            id="select-menu-edit"
            v-model="selectedMenuId"
            class="w3-selector-select"
            :disabled="loadingList"
          >
            <option value="">Select Menu</option>
            <option v-for="menu in menus" :key="menu.id" :value="menu.id">
              {{ menu.name }} ({{ menu.slug }})
            </option>
          </select>
          <div class="w3-selector-actions">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="!selectedMenuId || loadingMenu"
              @click="handleSelectSubmit"
            >
              Select
            </button>
            <template v-if="!readOnly">
              <span class="w3-selector-or">or</span>
              <button type="button" class="w3-create-link" @click="startCreateMenu">
                create new menu
              </button>
            </template>
          </div>
        </div>
      </div>
    </section>

    <!-- Main 2-Column W3CRM Layout (1/3 Left Add Items, 2/3 Right Structure) -->
    <div class="w3-menus-grid">
      <!-- Left Column: Add Menu Items -->
      <aside class="w3-menus-left">
        <section class="card w3-section-card">
          <div class="w3-card-header w3-collapsible-header" @click="leftPanelOpen = !leftPanelOpen">
            <span class="w3-card-title">{{ t("menus.title") }}</span>
            <span class="w3-collapse-chevron" :class="{ open: leftPanelOpen }">▾</span>
          </div>

          <div v-show="leftPanelOpen" class="w3-card-body w3-left-stack">
            <div v-if="addItemError" class="alert alert-error">{{ addItemError }}</div>

            <!-- Page / Content Box -->
            <div class="w3-inner-box">
              <div class="w3-inner-box-header" @click="contentBoxOpen = !contentBoxOpen">
                <span>Pages &amp; Articles</span>
                <span class="w3-collapse-chevron" :class="{ open: contentBoxOpen }">▾</span>
              </div>
              <div v-show="contentBoxOpen" class="w3-inner-box-body">
                <div class="w3-mini-tabs" role="tablist">
                  <button
                    type="button"
                    class="w3-mini-tab"
                    :class="{ active: contentTab === 'all' }"
                    @click="contentTab = 'all'"
                  >
                    View All
                  </button>
                  <button
                    type="button"
                    class="w3-mini-tab"
                    :class="{ active: contentTab === 'search' }"
                    @click="contentTab = 'search'"
                  >
                    Search
                  </button>
                </div>

                <div v-if="contentTab === 'search'" class="w3-tab-search-box">
                  <input
                    v-model="contentSearchQuery"
                    type="text"
                    placeholder="Enter Page or Article Name"
                    aria-label="Search pages and articles"
                  />
                </div>

                <div class="w3-checkbox-scroll">
                  <div v-if="loadingContents" class="muted">{{ t("common.loading") }}</div>
                  <div v-else-if="filteredContents.length === 0" class="muted">No content found.</div>
                  <label
                    v-for="item in filteredContents"
                    :key="item.id"
                    class="w3-check-item"
                  >
                    <input
                      v-model="selectedContentIds"
                      type="checkbox"
                      :value="item.id"
                      :disabled="readOnly || !showEditor"
                    />
                    <span class="w3-check-text">{{ item.title }}</span>
                    <span class="w3-check-type">{{ item.type }}</span>
                  </label>
                </div>

                <div class="w3-box-actions-links">
                  <button type="button" class="w3-link-btn" @click="selectAllContents">Select All</button>
                  <span class="w3-link-sep">|</span>
                  <button type="button" class="w3-link-btn" @click="deselectAllContents">Deselect All</button>
                </div>

                <button
                  type="button"
                  class="btn btn-primary btn-sm w3-add-to-menu-btn"
                  :disabled="readOnly || !showEditor || selectedContentIds.length === 0"
                  @click="addSelectedContentsToMenu"
                >
                  Add to Menu
                </button>
              </div>
            </div>

            <!-- Categories & Tags (Terms) Box -->
            <div class="w3-inner-box">
              <div class="w3-inner-box-header" @click="termsBoxOpen = !termsBoxOpen">
                <span>Categories &amp; Tags</span>
                <span class="w3-collapse-chevron" :class="{ open: termsBoxOpen }">▾</span>
              </div>
              <div v-show="termsBoxOpen" class="w3-inner-box-body">
                <div class="w3-mini-tabs" role="tablist">
                  <button
                    type="button"
                    class="w3-mini-tab"
                    :class="{ active: termTab === 'all' }"
                    @click="termTab = 'all'"
                  >
                    View All
                  </button>
                  <button
                    type="button"
                    class="w3-mini-tab"
                    :class="{ active: termTab === 'search' }"
                    @click="termTab = 'search'"
                  >
                    Search
                  </button>
                </div>

                <div v-if="termTab === 'search'" class="w3-tab-search-box">
                  <input
                    v-model="termSearchQuery"
                    type="text"
                    placeholder="Enter Category or Tag Name"
                    aria-label="Search categories and tags"
                  />
                </div>

                <div class="w3-checkbox-scroll">
                  <div v-if="loadingTerms" class="muted">{{ t("common.loading") }}</div>
                  <div v-else-if="filteredTerms.length === 0" class="muted">No terms found.</div>
                  <label
                    v-for="term in filteredTerms"
                    :key="term.id"
                    class="w3-check-item"
                  >
                    <input
                      v-model="selectedTermIds"
                      type="checkbox"
                      :value="term.id"
                      :disabled="readOnly || !showEditor"
                    />
                    <span class="w3-check-text">{{ term.name }}</span>
                    <span class="w3-check-type">{{ term.taxonomy }}</span>
                  </label>
                </div>

                <div class="w3-box-actions-links">
                  <button type="button" class="w3-link-btn" @click="selectAllTerms">Select All</button>
                  <span class="w3-link-sep">|</span>
                  <button type="button" class="w3-link-btn" @click="deselectAllTerms">Deselect All</button>
                </div>

                <button
                  type="button"
                  class="btn btn-primary btn-sm w3-add-to-menu-btn"
                  :disabled="readOnly || !showEditor || selectedTermIds.length === 0"
                  @click="addSelectedTermsToMenu"
                >
                  Add to Menu
                </button>
              </div>
            </div>

            <!-- Custom Links Box -->
            <div class="w3-inner-box">
              <div class="w3-inner-box-header" @click="linksBoxOpen = !linksBoxOpen">
                <span>Links</span>
                <span class="w3-collapse-chevron" :class="{ open: linksBoxOpen }">▾</span>
              </div>
              <div v-show="linksBoxOpen" class="w3-inner-box-body">
                <div class="w3-link-field-row">
                  <label for="w3-custom-url">URL</label>
                  <input
                    id="w3-custom-url"
                    v-model="customUrl"
                    type="text"
                    placeholder="https:// or /about"
                    :disabled="readOnly || !showEditor"
                  />
                </div>
                <div class="w3-link-field-row">
                  <label for="w3-custom-label">Link Text</label>
                  <input
                    id="w3-custom-label"
                    v-model="customLabel"
                    type="text"
                    placeholder="Menu items"
                    :disabled="readOnly || !showEditor"
                  />
                </div>
                <button
                  type="button"
                  class="btn btn-primary btn-sm w3-add-to-menu-btn"
                  :disabled="readOnly || !showEditor"
                  @click="addCustomLinkToMenu"
                >
                  Add to Menu
                </button>
              </div>
            </div>
          </div>
        </section>
      </aside>

      <!-- Right Column: Menu Structure -->
      <section class="w3-menus-right">
        <form class="card w3-section-card" @submit.prevent="handleSave">
          <div class="w3-card-header w3-structure-header">
            <div class="w3-menu-name-inline">
              <label for="menu-name" class="w3-card-title">Menu Name</label>
              <input
                id="menu-name"
                v-model="name"
                type="text"
                required
                maxlength="160"
                class="w3-menu-name-input"
                :disabled="readOnly || !showEditor"
                placeholder="e.g. Main Navigation"
                @input="onNameInput"
              />
            </div>

            <div class="w3-structure-header-actions">
              <button
                v-if="showEditor"
                type="button"
                class="btn btn-sm"
                @click="showAdvancedSettings = !showAdvancedSettings"
              >
                {{ showAdvancedSettings ? "Hide Settings" : "Settings" }}
              </button>
              <button
                v-if="!readOnly && showEditor"
                type="submit"
                class="btn w3-btn-save-menu"
                :disabled="saving"
              >
                {{ saving ? "Saving..." : isCreating ? "Create Menu" : "Save Menu" }}
              </button>
            </div>
          </div>

          <div class="w3-card-body">
            <div v-if="!showEditor" class="muted">
              Select a menu above or click "create new menu" to start building your menu.
            </div>

            <div v-else-if="loadingMenu" class="muted">{{ t("common.loading") }}</div>

            <template v-else>
              <!-- Optional Slug / Description / Multilang / Module Panels -->
              <div v-if="showAdvancedSettings || isCreating" class="w3-menu-meta-panel">
                <div class="w3-meta-grid">
                  <div class="form-group">
                    <label for="menu-slug">Slug</label>
                    <input
                      id="menu-slug"
                      v-model="slug"
                      type="text"
                      required
                      maxlength="120"
                      :disabled="readOnly"
                      placeholder="e.g. main"
                      @input="onSlugInput"
                    />
                  </div>
                  <div class="form-group">
                    <label for="menu-description">Description</label>
                    <input
                      id="menu-description"
                      v-model="description"
                      type="text"
                      :disabled="readOnly"
                      placeholder="Optional description"
                    />
                  </div>
                </div>

                <div class="form-group">
                  <MultiLangMenuPanel
                    :menu-id="editingId || undefined"
                    :lang="lang"
                    :slug="slug"
                    :metadata="metadata"
                    :read-only="readOnly"
                    @update:lang="lang = $event"
                    @update:metadata="metadata = $event"
                  />
                </div>

                <div
                  v-for="panel in menuEditorPanels"
                  :key="`${panel.moduleId}-${panel.id}`"
                  class="form-group"
                >
                  <label>{{ panel.title }}</label>
                  <component
                    :is="panel.component"
                    :menu-id="editingId || undefined"
                    :lang="lang"
                    :slug="slug"
                    :metadata="metadata"
                    :read-only="readOnly"
                    @update:lang="lang = $event"
                    @update:metadata="metadata = $event"
                  />
                </div>
              </div>

              <div class="w3-structure-intro">
                <h3>Menus Structure</h3>
                <p>
                  Add menu items from the column on the left. Drag items to reorder, or drop an item
                  onto the middle of another item to nest it as a child (max {{ MAX_MENU_DEPTH }} levels).
                </p>
              </div>

              <div v-if="items.length === 0" class="w3-empty-structure">
                No items in this menu yet. Add items from the left column.
              </div>

              <ol v-else class="w3-dd-list">
                <MenuTreeItem
                  v-for="item in items"
                  :key="item.id"
                  :item="item"
                  :root-items="items"
                  :depth="1"
                  :read-only="readOnly"
                  :dragging-id="draggingId"
                  :fetch-contents="fetchContents"
                  :fetch-terms="fetchTerms"
                  @move-up="handleMoveUp"
                  @move-down="handleMoveDown"
                  @indent="handleIndent"
                  @outdent="handleOutdent"
                  @remove="handleRemoveItem"
                  @update="handleUpdateItem"
                  @drag-start="handleDragStart"
                  @drag-end="handleDragEnd"
                  @drop-item="handleDropItem"
                />
              </ol>
            </template>
          </div>

          <div v-if="!readOnly && showEditor" class="w3-structure-footer">
            <button
              v-if="editingId && !isCreating"
              type="button"
              class="w3-delete-menu-link"
              :disabled="deleting"
              @click="handleDelete"
            >
              {{ deleting ? "Deleting..." : "Delete Menu" }}
            </button>
            <span v-else />

            <button type="submit" class="btn w3-btn-save-menu" :disabled="saving">
              {{ saving ? "Saving..." : isCreating ? "Create Menu" : "Save Menu" }}
            </button>
          </div>
        </form>
      </section>
    </div>
  </div>
</template>

<style scoped>
.w3-menus-page {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.w3-collapsible-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  user-select: none;
}

.w3-title-icon {
  width: 16px;
  height: 16px;
  margin-right: 0.45rem;
  vertical-align: -2px;
}

.w3-collapse-chevron {
  color: #9ca3af;
  font-size: 0.95rem;
  transition: transform 0.2s ease;
}

.w3-collapse-chevron.open {
  transform: rotate(180deg);
}

.w3-selector-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
}

.w3-selector-label {
  font-size: 0.875rem;
  font-weight: 600;
  color: #374151;
  margin: 0;
}

.w3-required {
  color: #dc2626;
}

.w3-selector-select {
  flex: 1;
  min-width: 220px;
  max-width: 420px;
}

.w3-selector-actions {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}

.w3-selector-or {
  font-size: 0.85rem;
  color: #6e7687;
}

.w3-create-link {
  background: none;
  border: none;
  padding: 0;
  color: #0d99ff;
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
}

.w3-create-link:hover {
  text-decoration: underline;
}

.w3-menus-grid {
  display: grid;
  grid-template-columns: minmax(280px, 1fr) minmax(0, 2fr);
  gap: 1.25rem;
  align-items: start;
}

.w3-left-stack {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.w3-inner-box {
  border: 1px solid #e6e6e6;
  border-radius: 10px;
  background: #fff;
  overflow: hidden;
}

.w3-inner-box-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem 1rem;
  font-size: 0.9rem;
  font-weight: 600;
  color: #0d99ff;
  cursor: pointer;
  user-select: none;
}

.w3-inner-box-body {
  padding: 0.85rem 1rem 1rem;
  border-top: 1px solid #eeeeee;
}

.w3-mini-tabs {
  display: flex;
  gap: 0.25rem;
  margin-bottom: 0.65rem;
}

.w3-mini-tab {
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 0.35rem 0.75rem;
  font-size: 0.8rem;
  color: #6e7687;
  cursor: pointer;
}

.w3-mini-tab.active {
  background: rgba(13, 153, 255, 0.1);
  color: #0d99ff;
  font-weight: 600;
}

.w3-tab-search-box {
  margin-bottom: 0.65rem;
}

.w3-checkbox-scroll {
  border: 1px solid #e6e6e6;
  border-radius: 6px;
  padding: 0.65rem 0.75rem;
  max-height: 210px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin-bottom: 0.65rem;
}

.w3-check-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.85rem;
  color: #374151;
  cursor: pointer;
  margin: 0;
}

.w3-check-item input[type="checkbox"] {
  width: auto;
  margin: 0;
}

.w3-check-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.w3-check-type {
  font-size: 0.7rem;
  color: #9ca3af;
  text-transform: capitalize;
}

.w3-box-actions-links {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.65rem;
  font-size: 0.8rem;
}

.w3-link-btn {
  background: none;
  border: none;
  padding: 0;
  color: #6e7687;
  cursor: pointer;
  font-size: 0.8rem;
}

.w3-link-btn:hover {
  color: #0d99ff;
}

.w3-link-sep {
  color: #cbd5e1;
}

.w3-link-field-row {
  display: grid;
  grid-template-columns: 80px 1fr;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.65rem;
}

.w3-link-field-row label {
  margin: 0;
  font-size: 0.82rem;
  font-weight: 600;
  color: #374151;
}

.w3-add-to-menu-btn {
  margin-top: 0.15rem;
}

.w3-structure-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.w3-menu-name-inline {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.w3-menu-name-input {
  width: 220px;
}

.w3-structure-header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.w3-btn-save-menu {
  background: #f3f4f6;
  color: #374151;
  border: 1px solid #d1d5db;
}

.w3-btn-save-menu:hover:not(:disabled) {
  background: #2c2c2c;
  border-color: #2c2c2c;
  color: #fff;
}

.w3-menu-meta-panel {
  padding: 0.9rem 1rem;
  margin-bottom: 1rem;
  border: 1px solid #e6e6e6;
  border-radius: 8px;
  background: #fafafa;
}

.w3-meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
}

.w3-structure-intro h3 {
  margin: 0 0 0.2rem;
  font-size: 0.95rem;
  font-weight: 600;
  color: #1f2937;
}

.w3-structure-intro p {
  margin: 0 0 1rem;
  font-size: 0.84rem;
  color: #6e7687;
}

.w3-empty-structure {
  padding: 1.5rem;
  border: 1px dashed #cbd5e1;
  border-radius: 8px;
  text-align: center;
  color: #6e7687;
  font-size: 0.875rem;
}

.w3-dd-list {
  margin: 0;
  padding: 0;
  max-width: 640px;
}

.w3-structure-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.85rem 1.25rem;
  border-top: 1px solid #e6e6e6;
}

.w3-delete-menu-link {
  background: none;
  border: none;
  padding: 0;
  color: #0d99ff;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
}

.w3-delete-menu-link:hover {
  color: #dc2626;
}

@media (max-width: 1024px) {
  .w3-menus-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .w3-meta-grid {
    grid-template-columns: 1fr;
  }
}
</style>
