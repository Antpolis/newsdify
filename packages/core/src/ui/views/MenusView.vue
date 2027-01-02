<script setup lang="ts">
import { v7 as uuidv7 } from "uuid";
import { computed, onMounted, ref } from "vue";
import type {
  AdminMenuDto,
  MenuItemTarget,
  MenuItemType,
  MenuSummaryDto
} from "../../dto/menu.dto.ts";
import { ApiError, apiFetch } from "../api.ts";
import { authState } from "../auth.ts";
import AsyncEntityPicker, { type EntityPickerItem } from "../components/AsyncEntityPicker.vue";
import MenuTreeItem from "../components/MenuTreeItem.vue";
import PaginationBar from "../components/PaginationBar.vue";
import { useI18n } from "../i18n/index.ts";
import { getEnabledMenuEditorPanels } from "../modules/index.ts";
import MultiLangMenuPanel from "../multilang/MultiLangMenuPanel.vue";
import {
  appendRootItem,
  indentItem,
  MAX_MENU_DEPTH,
  moveItemDown,
  moveItemUp,
  outdentItem,
  removeItemById,
  serializeMenuItems,
  slugifyMenuName,
  updateItemById,
  type EditableMenuItem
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

// List state
const menus = ref<MenuSummaryDto[]>([]);
const loadingList = ref(false);
const searchQuery = ref("");
const page = ref(1);
const perPage = ref(20);
const total = ref(0);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / perPage.value)));

// Editor state
const editingId = ref<string | null>(null);
const isCreating = ref(false);
const loadingMenu = ref(false);
const saving = ref(false);
const deleting = ref(false);
const errorMessage = ref("");
const successMessage = ref("");

const name = ref("");
const slug = ref("");
const slugManuallyEdited = ref(false);
const description = ref("");
const lang = ref<string | null>(null);
const metadata = ref<Record<string, Record<string, unknown>>>({});
const items = ref<EditableMenuItem[]>([]);

// Add item form state
const newItemType = ref<MenuItemType>("custom");
const newItemLabel = ref("");
const newItemUrl = ref("");
const newItemEntityId = ref("");
const newItemEntityLabel = ref("");
const newItemTarget = ref<MenuItemTarget>("_self");
const newItemCssClass = ref("");
const addItemError = ref("");

const showEditor = computed(() => isCreating.value || editingId.value !== null);

async function fetchMenuList() {
  loadingList.value = true;
  errorMessage.value = "";
  try {
    const params = new URLSearchParams();
    if (searchQuery.value.trim()) params.set("q", searchQuery.value.trim());
    params.set("page", String(page.value));
    params.set("perPage", String(perPage.value));

    const data = await apiFetch<MenuListResponse>(`/api/admin/menus?${params.toString()}`);
    menus.value = data.items ?? [];
    total.value = data.total ?? 0;
  } catch (err) {
    errorMessage.value = err instanceof ApiError ? err.message : "Failed to load menus";
  } finally {
    loadingList.value = false;
  }
}

async function selectMenu(id: string) {
  loadingMenu.value = true;
  errorMessage.value = "";
  successMessage.value = "";
  isCreating.value = false;
  editingId.value = id;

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

function startCreateMenu() {
  editingId.value = null;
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
  resetNewItemForm();
}

function onNameInput() {
  if (isCreating.value && !slugManuallyEdited.value) {
    slug.value = slugifyMenuName(name.value);
  }
}

function onSlugInput() {
  slugManuallyEdited.value = true;
}

function resetNewItemForm() {
  newItemLabel.value = "";
  newItemUrl.value = "";
  newItemEntityId.value = "";
  newItemEntityLabel.value = "";
  newItemTarget.value = "_self";
  newItemCssClass.value = "";
  addItemError.value = "";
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

function onPickNewEntity(picked: EntityPickerItem) {
  newItemEntityId.value = picked.id;
  newItemEntityLabel.value = picked.label;
  if (!newItemLabel.value.trim()) {
    newItemLabel.value = picked.label;
  }
}

function handleAddItem() {
  addItemError.value = "";
  const label = newItemLabel.value.trim();
  if (!label) {
    addItemError.value = "Item label is required.";
    return;
  }

  const item: EditableMenuItem = {
    id: uuidv7(),
    label,
    type: newItemType.value,
    target: newItemTarget.value,
    cssClass: newItemCssClass.value.trim() || undefined,
    children: []
  };

  if (newItemType.value === "custom") {
    const url = newItemUrl.value.trim();
    if (!url) {
      addItemError.value = "URL is required for Custom URL items.";
      return;
    }
    item.url = url;
  } else {
    if (!newItemEntityId.value) {
      addItemError.value =
        newItemType.value === "content"
          ? "Please select a linked content item."
          : "Please select a linked term.";
      return;
    }
    item.entityId = newItemEntityId.value;
    item.entityStatus = "ok";
    if (newItemType.value === "content") {
      item.entityTitle = newItemEntityLabel.value || label;
    } else {
      item.entityName = newItemEntityLabel.value || label;
    }
  }

  items.value = appendRootItem(items.value, item);
  resetNewItemForm();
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

async function handleSave() {
  if (readOnly.value) return;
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
    isCreating.value = false;
    items.value = [];
    successMessage.value = "Menu deleted.";
    await fetchMenuList();
  } catch (err) {
    errorMessage.value = err instanceof ApiError ? err.message : "Failed to delete menu";
  } finally {
    deleting.value = false;
  }
}

function handleSearch() {
  page.value = 1;
  fetchMenuList();
}

function handlePageChange(nextPage: number) {
  page.value = nextPage;
  fetchMenuList();
}

function handlePerPageChange(nextPerPage: number) {
  perPage.value = nextPerPage;
  page.value = 1;
  fetchMenuList();
}

onMounted(() => {
  fetchMenuList();
});
</script>

<template>
  <div class="menus-view">
    <div class="page-header">
      <h1>{{ t("menus.title") }}</h1>
      <button v-if="!readOnly" type="button" class="btn btn-primary" @click="startCreateMenu">
        {{ t("menus.create") }}
      </button>
    </div>

    <div v-if="errorMessage" class="alert alert-error" role="alert">{{ errorMessage }}</div>
    <div v-if="successMessage" class="alert alert-success" role="status">{{ successMessage }}</div>

    <div class="menus-layout">
      <section class="card w3-section-card menus-list-panel">
        <div class="w3-card-header">
          <span class="w3-card-title">{{ t("menus.title") }}</span>
        </div>
        <div class="w3-card-body">
          <form class="toolbar" @submit.prevent="handleSearch">
            <input
              v-model="searchQuery"
              type="text"
              :placeholder="t('common.search')"
              aria-label="Search menus"
            />
            <button type="submit" class="btn w3-btn-info">{{ t("common.search") }}</button>
          </form>

        <div v-if="loadingList" class="muted">{{ t("common.loading") }}</div>
        <div v-else-if="menus.length === 0" class="muted">No menus yet.</div>
        <ul v-else class="menus-list">
          <li v-for="menu in menus" :key="menu.id">
            <button
              type="button"
              class="menu-list-item"
              :class="{ active: editingId === menu.id && !isCreating }"
              @click="selectMenu(menu.id)"
            >
              <span class="menu-list-name">{{ menu.name }}</span>
              <span class="menu-list-meta">
                <code>{{ menu.slug }}</code>
                <span v-if="menu.lang"> · {{ menu.lang }}</span>
                <span> · {{ menu.itemCount }} items</span>
              </span>
            </button>
          </li>
        </ul>

        <PaginationBar
          v-if="total > perPage"
          :page="page"
          :total-pages="totalPages"
          :total="total"
          :per-page="perPage"
          @update:page="handlePageChange"
          @update:per-page="handlePerPageChange"
        />
        </div>
      </section>

      <section class="card w3-section-card menus-editor-panel">
        <div class="w3-card-header">
          <span class="w3-card-title">
            {{ isCreating ? t("menus.create") : editingId ? "Menu Structure" : "Menu Builder" }}
          </span>
        </div>
        <div class="w3-card-body">
        <div v-if="!showEditor" class="muted">
          Select a menu to edit or click "{{ t("menus.create") }}" to create one.
        </div>

        <div v-else-if="loadingMenu" class="muted">{{ t("common.loading") }}</div>

        <form v-else @submit.prevent="handleSave">
          <div class="editor-grid">
            <div class="form-group">
              <label for="menu-name">Name</label>
              <input
                id="menu-name"
                v-model="name"
                type="text"
                required
                maxlength="160"
                :disabled="readOnly"
                placeholder="e.g. Main Navigation"
                @input="onNameInput"
              />
            </div>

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

          <div v-if="!readOnly" class="add-item-box">
            <h3>Add Menu Item</h3>
            <div v-if="addItemError" class="alert alert-error">{{ addItemError }}</div>

            <div class="editor-grid">
              <div class="form-group">
                <label for="new-item-type">Type</label>
                <select id="new-item-type" v-model="newItemType" @change="newItemEntityId = ''">
                  <option value="custom">Custom URL</option>
                  <option value="content">Linked Content</option>
                  <option value="term">Linked Term</option>
                </select>
              </div>

              <div class="form-group">
                <label for="new-item-label">Label</label>
                <input
                  id="new-item-label"
                  v-model="newItemLabel"
                  type="text"
                  maxlength="160"
                  placeholder="Link text"
                />
              </div>

              <div v-if="newItemType === 'custom'" class="form-group">
                <label for="new-item-url">URL</label>
                <input
                  id="new-item-url"
                  v-model="newItemUrl"
                  type="text"
                  placeholder="/about or https://example.com"
                />
              </div>

              <div v-else-if="newItemType === 'content'" class="form-group">
                <label>Content</label>
                <AsyncEntityPicker
                  v-model="newItemEntityId"
                  :fetch-items="fetchContents"
                  placeholder="Search pages or articles..."
                  aria-label="Select Content"
                  @select="onPickNewEntity"
                />
              </div>

              <div v-else-if="newItemType === 'term'" class="form-group">
                <label>Term</label>
                <AsyncEntityPicker
                  v-model="newItemEntityId"
                  :fetch-items="fetchTerms"
                  placeholder="Search categories or tags..."
                  aria-label="Select Term"
                  @select="onPickNewEntity"
                />
              </div>

              <div class="form-group">
                <label for="new-item-target">Open in</label>
                <select id="new-item-target" v-model="newItemTarget">
                  <option value="_self">Same tab (_self)</option>
                  <option value="_blank">New tab (_blank)</option>
                </select>
              </div>

              <div class="form-group">
                <label for="new-item-css">CSS Class</label>
                <input
                  id="new-item-css"
                  v-model="newItemCssClass"
                  type="text"
                  maxlength="200"
                  placeholder="Optional CSS classes"
                />
              </div>
            </div>

            <button type="button" class="btn w3-btn-info" @click="handleAddItem">Add Item</button>
          </div>

          <div class="tree-section">
            <div class="tree-section-header">
              <h3>Menu Items</h3>
              <span class="muted">Max {{ MAX_MENU_DEPTH }} levels</span>
            </div>

            <div v-if="items.length === 0" class="muted">
              No items in this menu yet. Add an item above.
            </div>
            <ul v-else class="menu-tree-root">
              <MenuTreeItem
                v-for="item in items"
                :key="item.id"
                :item="item"
                :root-items="items"
                :depth="1"
                :read-only="readOnly"
                :fetch-contents="fetchContents"
                :fetch-terms="fetchTerms"
                @move-up="handleMoveUp"
                @move-down="handleMoveDown"
                @indent="handleIndent"
                @outdent="handleOutdent"
                @remove="handleRemoveItem"
                @update="handleUpdateItem"
              />
            </ul>
          </div>

          <div v-if="!readOnly" class="actions editor-actions">
            <button type="submit" class="btn btn-primary" :disabled="saving">
              {{ saving ? "Saving..." : isCreating ? "Create Menu" : "Save Menu" }}
            </button>
            <button
              v-if="editingId && !isCreating"
              type="button"
              class="btn btn-danger"
              :disabled="deleting"
              @click="handleDelete"
            >
              {{ deleting ? "Deleting..." : t("common.delete") }}
            </button>
          </div>
        </form>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.menus-layout {
  display: grid;
  grid-template-columns: minmax(260px, 340px) 1fr;
  gap: 1.15rem;
  align-items: start;
}

@media (max-width: 900px) {
  .menus-layout {
    grid-template-columns: 1fr;
  }
}

.menus-list {
  list-style: none;
  margin: 0.75rem 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.menu-list-item {
  width: 100%;
  text-align: left;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  padding: 0.65rem 0.8rem;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.menu-list-item:hover {
  border-color: var(--primary);
}

.menu-list-item.active {
  border-color: var(--primary);
  background: var(--primary-tint);
}

.menu-list-name {
  font-weight: 500;
  font-size: 13px;
  color: var(--text);
}

.menu-list-meta {
  font-size: 11.5px;
  color: var(--muted);
}

.editor-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 0.75rem;
}

.add-item-box {
  margin: 1rem 0;
  padding: 1rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg);
}

.add-item-box h3,
.tree-section h3 {
  margin: 0 0 0.65rem;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--primary);
}

.tree-section {
  margin-top: 1rem;
}

.tree-section-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}

.menu-tree-root {
  margin: 0;
  padding: 0;
}

.editor-actions {
  margin-top: 1.25rem;
  display: flex;
  gap: 0.75rem;
}
</style>
