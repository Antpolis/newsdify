<script setup lang="ts">
import { computed, ref } from "vue";
import type { MenuItemTarget } from "../../dto/menu.dto.ts";
import {
  canIndentItem,
  canMoveItemDown,
  canMoveItemUp,
  canOutdentItem,
  MAX_MENU_DEPTH,
  type EditableMenuItem
} from "../utils/menu-tree.ts";
import AsyncEntityPicker, { type EntityPickerItem } from "./AsyncEntityPicker.vue";

defineOptions({ name: "MenuTreeItem" });

const props = defineProps<{
  item: EditableMenuItem;
  rootItems: EditableMenuItem[];
  depth: number;
  readOnly?: boolean;
  fetchContents: (query: string) => Promise<EntityPickerItem[]>;
  fetchTerms: (query: string) => Promise<EntityPickerItem[]>;
}>();

const emit = defineEmits<{
  (e: "move-up", id: string): void;
  (e: "move-down", id: string): void;
  (e: "indent", id: string): void;
  (e: "outdent", id: string): void;
  (e: "remove", id: string): void;
  (e: "update", id: string, patch: Partial<Omit<EditableMenuItem, "id" | "children">>): void;
}>();

const expanded = ref(false);

const allowUp = computed(() => !props.readOnly && canMoveItemUp(props.rootItems, props.item.id));
const allowDown = computed(() => !props.readOnly && canMoveItemDown(props.rootItems, props.item.id));
const allowIndent = computed(
  () => !props.readOnly && canIndentItem(props.rootItems, props.item.id, MAX_MENU_DEPTH)
);
const allowOutdent = computed(
  () => !props.readOnly && canOutdentItem(props.rootItems, props.item.id)
);

const typeLabel = computed(() => {
  if (props.item.type === "content") return "Content";
  if (props.item.type === "term") return "Term";
  return "Custom URL";
});

const initialEntityItems = computed<EntityPickerItem[]>(() => {
  if (!props.item.entityId) return [];
  const label = props.item.entityTitle || props.item.entityName || props.item.entityId;
  return [{ id: props.item.entityId, label, sublabel: props.item.resolvedUrl ?? undefined }];
});

const previewUrl = computed(() => {
  if (props.item.type === "custom") return props.item.url || "";
  return props.item.resolvedUrl || "";
});

function onLabelInput(event: Event) {
  emit("update", props.item.id, { label: (event.target as HTMLInputElement).value });
}

function onUrlInput(event: Event) {
  emit("update", props.item.id, { url: (event.target as HTMLInputElement).value });
}

function onTargetChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value as MenuItemTarget;
  emit("update", props.item.id, { target: value === "_blank" ? "_blank" : "_self" });
}

function onCssClassInput(event: Event) {
  emit("update", props.item.id, { cssClass: (event.target as HTMLInputElement).value });
}

function onEntityChange(entityId: string) {
  emit("update", props.item.id, { entityId, entityStatus: "ok" });
}

function onEntitySelect(picked: EntityPickerItem) {
  const patch: Partial<Omit<EditableMenuItem, "id" | "children">> = {
    entityId: picked.id,
    entityStatus: "ok"
  };
  if (props.item.type === "content") {
    patch.entityTitle = picked.label;
  } else if (props.item.type === "term") {
    patch.entityName = picked.label;
  }
  if (!props.item.label.trim()) {
    patch.label = picked.label;
  }
  emit("update", props.item.id, patch);
}
</script>

<template>
  <li class="menu-tree-node" :data-depth="depth">
    <div class="menu-tree-card" :class="{ 'is-stale': item.entityStatus && item.entityStatus !== 'ok' }">
      <div class="menu-tree-header">
        <div class="menu-tree-info">
          <span class="menu-tree-label">{{ item.label || "(Untitled)" }}</span>
          <span class="menu-badge menu-badge-type">{{ typeLabel }}</span>
          <span class="menu-badge menu-badge-depth">L{{ depth }}</span>
          <span
            v-if="item.entityStatus === 'deleted'"
            class="menu-badge menu-badge-deleted"
            title="Linked entity was deleted and will be hidden on the public site"
          >
            Deleted
          </span>
          <span
            v-else-if="item.entityStatus === 'unpublished'"
            class="menu-badge menu-badge-unpublished"
            title="Linked content is unpublished and will be hidden on the public site"
          >
            Unpublished
          </span>
          <span v-if="previewUrl" class="menu-tree-url">{{ previewUrl }}</span>
        </div>

        <div class="menu-tree-actions">
          <button
            v-if="!readOnly"
            type="button"
            class="btn btn-sm"
            :disabled="!allowUp"
            title="Move up"
            aria-label="Move item up"
            @click="emit('move-up', item.id)"
          >
            ↑
          </button>
          <button
            v-if="!readOnly"
            type="button"
            class="btn btn-sm"
            :disabled="!allowDown"
            title="Move down"
            aria-label="Move item down"
            @click="emit('move-down', item.id)"
          >
            ↓
          </button>
          <button
            v-if="!readOnly"
            type="button"
            class="btn btn-sm"
            :disabled="!allowOutdent"
            title="Outdent"
            aria-label="Outdent item"
            @click="emit('outdent', item.id)"
          >
            ←
          </button>
          <button
            v-if="!readOnly"
            type="button"
            class="btn btn-sm"
            :disabled="!allowIndent"
            :title="allowIndent ? 'Indent (nest under previous item)' : `Max depth is ${MAX_MENU_DEPTH} levels`"
            aria-label="Indent item"
            @click="emit('indent', item.id)"
          >
            →
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >
            {{ expanded ? "Close" : "Edit" }}
          </button>
          <button
            v-if="!readOnly"
            type="button"
            class="btn btn-sm btn-danger"
            aria-label="Remove item"
            @click="emit('remove', item.id)"
          >
            Remove
          </button>
        </div>
      </div>

      <div v-if="expanded" class="menu-tree-editor">
        <div class="menu-tree-grid">
          <div class="form-group">
            <label>Label</label>
            <input
              type="text"
              :value="item.label"
              :disabled="readOnly"
              maxlength="160"
              @input="onLabelInput"
            />
          </div>

          <div v-if="item.type === 'custom'" class="form-group">
            <label>URL</label>
            <input
              type="text"
              :value="item.url ?? ''"
              :disabled="readOnly"
              placeholder="/about or https://example.com"
              @input="onUrlInput"
            />
          </div>

          <div v-else-if="item.type === 'content'" class="form-group">
            <label>Linked Content</label>
            <AsyncEntityPicker
              :model-value="item.entityId ?? ''"
              :fetch-items="fetchContents"
              :initial-items="initialEntityItems"
              :disabled="readOnly"
              placeholder="Search pages or articles..."
              aria-label="Linked Content"
              @update:model-value="onEntityChange"
              @select="onEntitySelect"
            />
          </div>

          <div v-else-if="item.type === 'term'" class="form-group">
            <label>Linked Term</label>
            <AsyncEntityPicker
              :model-value="item.entityId ?? ''"
              :fetch-items="fetchTerms"
              :initial-items="initialEntityItems"
              :disabled="readOnly"
              placeholder="Search categories or tags..."
              aria-label="Linked Term"
              @update:model-value="onEntityChange"
              @select="onEntitySelect"
            />
          </div>

          <div class="form-group">
            <label>Open in</label>
            <select :value="item.target ?? '_self'" :disabled="readOnly" @change="onTargetChange">
              <option value="_self">Same tab (_self)</option>
              <option value="_blank">New tab (_blank)</option>
            </select>
          </div>

          <div class="form-group">
            <label>CSS Class</label>
            <input
              type="text"
              :value="item.cssClass ?? ''"
              :disabled="readOnly"
              maxlength="200"
              placeholder="e.g. nav-highlight cta-btn"
              @input="onCssClassInput"
            />
          </div>
        </div>
      </div>
    </div>

    <ul v-if="item.children && item.children.length > 0" class="menu-tree-children">
      <MenuTreeItem
        v-for="child in item.children"
        :key="child.id"
        :item="child"
        :root-items="rootItems"
        :depth="depth + 1"
        :read-only="readOnly"
        :fetch-contents="fetchContents"
        :fetch-terms="fetchTerms"
        @move-up="emit('move-up', $event)"
        @move-down="emit('move-down', $event)"
        @indent="emit('indent', $event)"
        @outdent="emit('outdent', $event)"
        @remove="emit('remove', $event)"
        @update="(id, patch) => emit('update', id, patch)"
      />
    </ul>
  </li>
</template>

<style scoped>
.menu-tree-node {
  list-style: none;
  margin: 0.45rem 0;
}

.menu-tree-children {
  margin: 0.35rem 0 0 1.5rem;
  padding-left: 0.75rem;
  border-left: 2px solid #e2e8f0;
}

.menu-tree-card {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #ffffff;
  padding: 0.6rem 0.75rem;
}

.menu-tree-card.is-stale {
  border-color: #f59e0b;
  background: #fffbeb;
}

.menu-tree-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.menu-tree-info {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
  min-width: 0;
}

.menu-tree-label {
  font-weight: 600;
  color: #0f172a;
}

.menu-tree-url {
  font-size: 0.8rem;
  color: #64748b;
  font-family: monospace;
}

.menu-badge {
  display: inline-flex;
  align-items: center;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 600;
}

.menu-badge-type {
  background: #e2e8f0;
  color: #334155;
}

.menu-badge-depth {
  background: #f1f5f9;
  color: #64748b;
}

.menu-badge-deleted {
  background: #fee2e2;
  color: #991b1b;
}

.menu-badge-unpublished {
  background: #fef3c7;
  color: #92400e;
}

.menu-tree-actions {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  flex-wrap: wrap;
}

.menu-tree-editor {
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid #e2e8f0;
}

.menu-tree-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 0.75rem;
}
</style>
