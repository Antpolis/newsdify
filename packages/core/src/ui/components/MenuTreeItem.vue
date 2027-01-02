<script setup lang="ts">
import { computed, ref } from "vue";
import type { MenuItemTarget } from "../../dto/menu.dto.ts";
import {
  canDropItem,
  canIndentItem,
  canMoveItemDown,
  canMoveItemUp,
  canOutdentItem,
  MAX_MENU_DEPTH,
  type EditableMenuItem,
  type MenuDropPosition
} from "../utils/menu-tree.ts";
import AsyncEntityPicker, { type EntityPickerItem } from "./AsyncEntityPicker.vue";

defineOptions({ name: "MenuTreeItem" });

const props = defineProps<{
  item: EditableMenuItem;
  rootItems: EditableMenuItem[];
  depth: number;
  readOnly?: boolean;
  draggingId?: string | null;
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
  (e: "drag-start", id: string): void;
  (e: "drag-end"): void;
  (e: "drop-item", payload: { dragId: string; targetId: string; position: MenuDropPosition }): void;
}>();

const expanded = ref(false);
const dropPosition = ref<MenuDropPosition | null>(null);

const isDraggingSelf = computed(() => props.draggingId === props.item.id);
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
  return "Custom Link";
});

const initialEntityItems = computed<EntityPickerItem[]>(() => {
  if (!props.item.entityId) return [];
  const label = props.item.entityTitle || props.item.entityName || props.item.entityId;
  return [{ id: props.item.entityId, label, sublabel: props.item.resolvedUrl ?? undefined }];
});

const originalLabel = computed(() => {
  if (props.item.type === "content") return props.item.entityTitle || props.item.label;
  if (props.item.type === "term") return props.item.entityName || props.item.label;
  return "";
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

function handleDragStart(event: DragEvent) {
  if (props.readOnly) {
    event.preventDefault();
    return;
  }
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", props.item.id);
  }
  emit("drag-start", props.item.id);
}

function handleDragEnd() {
  dropPosition.value = null;
  emit("drag-end");
}

function computeDropPosition(event: DragEvent): MenuDropPosition | null {
  const dragId = props.draggingId;
  if (props.readOnly || !dragId || dragId === props.item.id) return null;

  const targetEl = event.currentTarget as HTMLElement | null;
  if (!targetEl) return null;
  const rect = targetEl.getBoundingClientRect();
  const ratio = (event.clientY - rect.top) / Math.max(rect.height, 1);

  let desired: MenuDropPosition;
  if (ratio < 0.28) {
    desired = "before";
  } else if (ratio > 0.72) {
    desired = "after";
  } else {
    desired = "inside";
  }

  if (canDropItem(props.rootItems, dragId, props.item.id, desired, MAX_MENU_DEPTH)) {
    return desired;
  }
  if (
    desired === "inside" &&
    canDropItem(props.rootItems, dragId, props.item.id, "after", MAX_MENU_DEPTH)
  ) {
    return "after";
  }
  return null;
}

function handleDragOver(event: DragEvent) {
  const pos = computeDropPosition(event);
  if (!pos) {
    dropPosition.value = null;
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = "move";
  }
  dropPosition.value = pos;
}

function handleDragLeave(event: DragEvent) {
  const currentTarget = event.currentTarget as HTMLElement | null;
  const related = event.relatedTarget as Node | null;
  if (currentTarget && related && currentTarget.contains(related)) {
    return;
  }
  dropPosition.value = null;
}

function handleDrop(event: DragEvent) {
  event.preventDefault();
  const dragId = props.draggingId || event.dataTransfer?.getData("text/plain") || "";
  const pos = dropPosition.value ?? computeDropPosition(event);
  dropPosition.value = null;
  if (!dragId || !pos) return;
  emit("drop-item", { dragId, targetId: props.item.id, position: pos });
}
</script>

<template>
  <li class="w3-dd-item" :data-depth="depth">
    <div
      class="w3-menu-ac-card"
      :class="{
        'is-stale': item.entityStatus && item.entityStatus !== 'ok',
        'is-dragging': isDraggingSelf,
        'drop-before': dropPosition === 'before',
        'drop-inside': dropPosition === 'inside',
        'drop-after': dropPosition === 'after'
      }"
      :draggable="!readOnly"
      @dragstart.stop="handleDragStart"
      @dragend.stop="handleDragEnd"
      @dragover.stop="handleDragOver"
      @dragleave.stop="handleDragLeave"
      @drop.stop="handleDrop"
    >
      <div class="w3-menu-ac-header">
        <div
          v-if="!readOnly"
          class="w3-dd-handle"
          title="Drag to reorder or drop onto another item to nest"
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="5 9 2 12 5 15" />
            <polyline points="9 5 12 2 15 5" />
            <polyline points="15 19 12 22 9 19" />
            <polyline points="19 9 22 12 19 15" />
            <line x1="2" y1="12" x2="22" y2="12" />
            <line x1="12" y1="2" x2="12" y2="22" />
          </svg>
        </div>

        <button
          type="button"
          class="w3-menu-ac-trigger"
          :class="{ 'no-handle': readOnly }"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          <span class="w3-menu-ac-title-wrap">
            <span class="w3-menu-ac-title">{{ item.label || "(Untitled)" }}</span>
            <span class="w3-menu-ac-type">{{ typeLabel }}</span>
            <span
              v-if="dropPosition === 'inside'"
              class="w3-drop-child-pill"
            >
              Drop as child
            </span>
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
          </span>
          <span class="w3-menu-ac-arrow" :class="{ open: expanded }">▾</span>
        </button>
      </div>

      <div v-if="expanded" class="w3-menu-ac-body">
        <div class="w3-menu-ac-grid">
          <div v-if="item.type === 'custom'" class="form-group w3-span-full">
            <label>URL</label>
            <input
              type="text"
              :value="item.url ?? ''"
              :disabled="readOnly"
              placeholder="/about or https://example.com"
              @input="onUrlInput"
            />
          </div>

          <div v-else-if="item.type === 'content'" class="form-group w3-span-full">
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

          <div v-else-if="item.type === 'term'" class="form-group w3-span-full">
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
            <label>Navigation Label</label>
            <input
              type="text"
              :value="item.label"
              :disabled="readOnly"
              maxlength="160"
              @input="onLabelInput"
            />
          </div>

          <div class="form-group">
            <label>CSS Class</label>
            <input
              type="text"
              :value="item.cssClass ?? ''"
              :disabled="readOnly"
              maxlength="200"
              placeholder="e.g. nav-highlight"
              @input="onCssClassInput"
            />
          </div>

          <div class="form-group">
            <label>Open in</label>
            <select :value="item.target ?? '_self'" :disabled="readOnly" @change="onTargetChange">
              <option value="_self">Same tab (_self)</option>
              <option value="_blank">New tab (_blank)</option>
            </select>
          </div>
        </div>

        <p v-if="originalLabel" class="w3-dz-terms">
          Original: <span>{{ originalLabel }}</span>
        </p>

        <div class="w3-menu-ac-footer">
          <div class="w3-menu-ac-links">
            <button
              v-if="!readOnly"
              type="button"
              class="w3-link-btn w3-link-danger"
              @click="emit('remove', item.id)"
            >
              Remove
            </button>
            <span v-if="!readOnly" class="w3-link-sep">|</span>
            <button type="button" class="w3-link-btn" @click="expanded = false">
              Cancel
            </button>
          </div>

          <div v-if="!readOnly" class="w3-menu-ac-move-btns">
            <button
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
              type="button"
              class="btn btn-sm"
              :disabled="!allowOutdent"
              title="Outdent (move to parent level)"
              aria-label="Outdent item"
              @click="emit('outdent', item.id)"
            >
              ←
            </button>
            <button
              type="button"
              class="btn btn-sm"
              :disabled="!allowIndent"
              :title="allowIndent ? 'Indent (make child of previous item)' : `Max depth is ${MAX_MENU_DEPTH} levels`"
              aria-label="Indent item"
              @click="emit('indent', item.id)"
            >
              →
            </button>
          </div>
        </div>
      </div>
    </div>

    <ol v-if="item.children && item.children.length > 0" class="w3-dd-children">
      <MenuTreeItem
        v-for="child in item.children"
        :key="child.id"
        :item="child"
        :root-items="rootItems"
        :depth="depth + 1"
        :read-only="readOnly"
        :dragging-id="draggingId"
        :fetch-contents="fetchContents"
        :fetch-terms="fetchTerms"
        @move-up="emit('move-up', $event)"
        @move-down="emit('move-down', $event)"
        @indent="emit('indent', $event)"
        @outdent="emit('outdent', $event)"
        @remove="emit('remove', $event)"
        @update="(id, patch) => emit('update', id, patch)"
        @drag-start="emit('drag-start', $event)"
        @drag-end="emit('drag-end')"
        @drop-item="emit('drop-item', $event)"
      />
    </ol>
  </li>
</template>

<style scoped>
.w3-dd-item {
  list-style: none;
  margin-bottom: 0.85rem;
}

.w3-dd-children {
  margin: 0.65rem 0 0 2rem;
  padding: 0 0 0 0.75rem;
  border-left: 2px dashed #dbe4f0;
}

.w3-menu-ac-card {
  position: relative;
  border-radius: 6px;
  transition: opacity 0.15s ease, box-shadow 0.15s ease;
}

.w3-menu-ac-card.is-dragging {
  opacity: 0.45;
}

.w3-menu-ac-card.drop-before::before {
  content: "";
  position: absolute;
  top: -5px;
  left: 0;
  right: 0;
  height: 3px;
  background: #0d99ff;
  border-radius: 2px;
  z-index: 10;
}

.w3-menu-ac-card.drop-after::after {
  content: "";
  position: absolute;
  bottom: -5px;
  left: 0;
  right: 0;
  height: 3px;
  background: #0d99ff;
  border-radius: 2px;
  z-index: 10;
}

.w3-menu-ac-card.drop-inside > .w3-menu-ac-header {
  border-color: #0d99ff;
  background: rgba(13, 153, 255, 0.08);
  box-shadow: 0 0 0 2px rgba(13, 153, 255, 0.2);
}

.w3-menu-ac-header {
  position: relative;
  border: 1px solid #e6e6e6;
  border-radius: 6px;
  background: #fff;
  overflow: hidden;
  transition: border-color 0.2s ease, background-color 0.2s ease;
}

.w3-menu-ac-card.is-stale > .w3-menu-ac-header {
  border-color: #f59e0b;
  background: #fffbeb;
}

.w3-dd-handle {
  position: absolute;
  top: 0;
  left: 0;
  bottom: 0;
  width: 3.1rem;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(13, 153, 255, 0.85);
  color: #fff;
  cursor: grab;
  z-index: 2;
}

.w3-dd-handle:active {
  cursor: grabbing;
}

.w3-dd-handle svg {
  width: 16px;
  height: 16px;
}

.w3-menu-ac-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.85rem 1.15rem 0.85rem 4rem;
  background: transparent;
  border: none;
  color: #053d66;
  font-size: 0.875rem;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
}

.w3-menu-ac-trigger.no-handle {
  padding-left: 1rem;
}

.w3-menu-ac-title-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  min-width: 0;
}

.w3-menu-ac-title {
  font-weight: 500;
}

.w3-menu-ac-type {
  font-size: 0.72rem;
  color: #6e7687;
  font-weight: 400;
}

.w3-drop-child-pill {
  font-size: 0.7rem;
  font-weight: 600;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  background: #0d99ff;
  color: #fff;
}

.w3-menu-ac-arrow {
  color: #9ca3af;
  font-size: 0.9rem;
  transition: transform 0.2s ease;
  flex-shrink: 0;
}

.w3-menu-ac-arrow.open {
  transform: rotate(180deg);
}

.w3-menu-ac-body {
  padding: 1rem 1.25rem;
  border: 1px solid #e6e6e6;
  border-top: none;
  border-radius: 0 0 6px 6px;
  background: #fff;
  margin-top: -3px;
}

.w3-menu-ac-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
}

.w3-span-full {
  grid-column: 1 / -1;
}

.w3-dz-terms {
  margin: 0.5rem 0 0.75rem;
  font-size: 0.8rem;
  color: #64748b;
}

.w3-dz-terms span {
  color: #0d99ff;
  font-weight: 500;
}

.w3-menu-ac-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid #f1f5f9;
}

.w3-menu-ac-links {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.82rem;
}

.w3-link-btn {
  background: none;
  border: none;
  padding: 0;
  color: #6e7687;
  cursor: pointer;
  font-size: 0.82rem;
}

.w3-link-btn:hover {
  color: #0d99ff;
}

.w3-link-danger:hover {
  color: #dc2626;
}

.w3-link-sep {
  color: #cbd5e1;
}

.w3-menu-ac-move-btns {
  display: flex;
  gap: 0.25rem;
}

.menu-badge {
  font-size: 0.7rem;
  padding: 0.1rem 0.4rem;
  border-radius: 999px;
  font-weight: 600;
}

.menu-badge-deleted {
  background: #fee2e2;
  color: #991b1b;
}

.menu-badge-unpublished {
  background: #fef3c7;
  color: #92400e;
}

@media (max-width: 640px) {
  .w3-menu-ac-grid {
    grid-template-columns: 1fr;
  }
}
</style>
