<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

export interface EntityPickerItem {
  id: string;
  label: string;
  sublabel?: string;
  thumbnailUrl?: string;
}

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    modelValues?: string[];
    multiple?: boolean;
    fetchItems: (query: string) => Promise<EntityPickerItem[]>;
    hydrateItem?: (id: string) => Promise<EntityPickerItem | null>;
    initialItems?: EntityPickerItem[];
    placeholder?: string;
    emptyText?: string;
    disabled?: boolean;
    excludeIds?: string[];
    clearable?: boolean;
    inputId?: string;
    ariaLabel?: string;
    debounceMs?: number;
  }>(),
  {
    modelValue: "",
    modelValues: () => [],
    multiple: false,
    hydrateItem: undefined,
    initialItems: () => [],
    placeholder: "Search...",
    emptyText: "No results found",
    disabled: false,
    excludeIds: () => [],
    clearable: true,
    inputId: undefined,
    ariaLabel: undefined,
    debounceMs: 250
  }
);

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
  (e: "update:modelValues", value: string[]): void;
  (e: "select", item: EntityPickerItem): void;
  (e: "remove", id: string): void;
}>();

const rootRef = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);

const searchQuery = ref("");
const isOpen = ref(false);
const loading = ref(false);
const error = ref("");
const options = ref<EntityPickerItem[]>([]);
const activeIndex = ref(-1);

const cache = ref<Record<string, EntityPickerItem>>({});
const hydratingIds = new Set<string>();

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let requestSeq = 0;

const selectedIds = computed<string[]>(() => {
  if (props.multiple) {
    return props.modelValues ?? [];
  }
  return props.modelValue ? [props.modelValue] : [];
});

const selectedItems = computed<EntityPickerItem[]>(() =>
  selectedIds.value.map((id) => cache.value[id] ?? { id, label: id })
);

const visibleOptions = computed<EntityPickerItem[]>(() => {
  const excluded = new Set(props.excludeIds ?? []);
  return options.value.filter((item) => !excluded.has(item.id));
});

function rememberItems(items: EntityPickerItem[]) {
  if (items.length === 0) return;
  const next = { ...cache.value };
  for (const item of items) {
    next[item.id] = item;
  }
  cache.value = next;
}

function hydrateMissingSelected() {
  if (!props.hydrateItem) return;
  for (const id of selectedIds.value) {
    if (!id || cache.value[id] || hydratingIds.has(id)) continue;
    hydratingIds.add(id);
    props
      .hydrateItem(id)
      .then((item) => {
        if (item) {
          cache.value = { ...cache.value, [item.id]: item };
        }
      })
      .catch(() => {
        // Keep existing ID fallback if hydration fails
      })
      .finally(() => {
        hydratingIds.delete(id);
      });
  }
}

watch(
  () => props.initialItems,
  (items) => {
    if (items && items.length > 0) {
      rememberItems(items);
    }
  },
  { immediate: true, deep: true }
);

watch(
  selectedIds,
  () => {
    hydrateMissingSelected();
  },
  { immediate: true }
);

async function runSearch(query: string) {
  const seq = ++requestSeq;
  loading.value = true;
  error.value = "";
  try {
    const result = await props.fetchItems(query.trim());
    if (seq !== requestSeq) return;
    options.value = result;
    rememberItems(result);
    activeIndex.value = visibleOptions.value.length > 0 ? 0 : -1;
  } catch (err) {
    if (seq !== requestSeq) return;
    options.value = [];
    error.value = err instanceof Error ? err.message : "Failed to load options";
  } finally {
    if (seq === requestSeq) {
      loading.value = false;
    }
  }
}

function scheduleSearch(query: string) {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    runSearch(query);
  }, props.debounceMs);
}

function onFocus() {
  if (props.disabled) return;
  isOpen.value = true;
  if (options.value.length === 0 && !loading.value) {
    runSearch(searchQuery.value);
  }
}

function onInput(event: Event) {
  const value = (event.target as HTMLInputElement).value;
  searchQuery.value = value;
  isOpen.value = true;
  scheduleSearch(value);
}

function isSelected(id: string): boolean {
  return selectedIds.value.includes(id);
}

function selectOption(item: EntityPickerItem) {
  if (props.disabled) return;
  cache.value = { ...cache.value, [item.id]: item };

  if (props.multiple) {
    const current = props.modelValues ?? [];
    if (current.includes(item.id)) {
      emit(
        "update:modelValues",
        current.filter((id) => id !== item.id)
      );
      emit("remove", item.id);
    } else {
      emit("update:modelValues", [...current, item.id]);
      emit("select", item);
    }
    searchQuery.value = "";
    inputRef.value?.focus();
  } else {
    emit("update:modelValue", item.id);
    emit("select", item);
    searchQuery.value = "";
    isOpen.value = false;
  }
}

function removeSelected(id: string) {
  if (props.disabled) return;
  if (props.multiple) {
    emit(
      "update:modelValues",
      (props.modelValues ?? []).filter((itemId) => itemId !== id)
    );
  } else {
    emit("update:modelValue", "");
  }
  emit("remove", id);
}

function onKeydown(event: KeyboardEvent) {
  if (props.disabled) return;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    if (!isOpen.value) {
      isOpen.value = true;
      if (options.value.length === 0) runSearch(searchQuery.value);
      return;
    }
    if (visibleOptions.value.length > 0) {
      activeIndex.value = (activeIndex.value + 1) % visibleOptions.value.length;
    }
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    if (visibleOptions.value.length > 0) {
      activeIndex.value =
        activeIndex.value <= 0 ? visibleOptions.value.length - 1 : activeIndex.value - 1;
    }
  } else if (event.key === "Enter") {
    if (isOpen.value && activeIndex.value >= 0 && activeIndex.value < visibleOptions.value.length) {
      event.preventDefault();
      selectOption(visibleOptions.value[activeIndex.value]);
    }
  } else if (event.key === "Escape") {
    isOpen.value = false;
  }
}

function onDocumentMouseDown(event: MouseEvent) {
  if (!rootRef.value) return;
  if (!rootRef.value.contains(event.target as Node)) {
    isOpen.value = false;
  }
}

onMounted(() => {
  document.addEventListener("mousedown", onDocumentMouseDown);
});

onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onDocumentMouseDown);
  if (debounceTimer) clearTimeout(debounceTimer);
});
</script>

<template>
  <div ref="rootRef" class="aep-root" :class="{ 'aep-disabled': disabled }">
    <div v-if="selectedItems.length > 0" class="aep-chips">
      <span v-for="item in selectedItems" :key="item.id" class="aep-chip">
        <img
          v-if="item.thumbnailUrl"
          :src="item.thumbnailUrl"
          :alt="item.label"
          class="aep-thumb"
        />
        <span class="aep-chip-label">{{ item.label }}</span>
        <span v-if="item.sublabel" class="aep-chip-sub">({{ item.sublabel }})</span>
        <button
          v-if="!disabled && clearable"
          type="button"
          class="aep-chip-remove"
          :aria-label="`Remove ${item.label}`"
          @click="removeSelected(item.id)"
        >
          &times;
        </button>
      </span>
    </div>

    <div v-if="!disabled || selectedItems.length === 0" class="aep-control">
      <input
        :id="inputId"
        ref="inputRef"
        type="text"
        class="aep-input"
        role="combobox"
        autocomplete="off"
        :value="searchQuery"
        :placeholder="placeholder"
        :disabled="disabled"
        :aria-label="ariaLabel"
        :aria-expanded="isOpen"
        aria-autocomplete="list"
        @focus="onFocus"
        @input="onInput"
        @keydown="onKeydown"
      />
    </div>

    <div v-if="isOpen && !disabled" class="aep-dropdown" role="listbox">
      <div v-if="loading" class="aep-state">Loading...</div>
      <div v-else-if="error" class="aep-state aep-error">{{ error }}</div>
      <div v-else-if="visibleOptions.length === 0" class="aep-state">{{ emptyText }}</div>
      <button
        v-for="(item, idx) in visibleOptions"
        v-else
        :key="item.id"
        type="button"
        role="option"
        class="aep-option"
        :class="{ active: idx === activeIndex, selected: isSelected(item.id) }"
        :aria-selected="isSelected(item.id)"
        @click="selectOption(item)"
      >
        <img
          v-if="item.thumbnailUrl"
          :src="item.thumbnailUrl"
          :alt="item.label"
          class="aep-thumb"
        />
        <span class="aep-option-text">
          <span class="aep-option-label">{{ item.label }}</span>
          <span v-if="item.sublabel" class="aep-option-sub">{{ item.sublabel }}</span>
        </span>
        <span v-if="multiple && isSelected(item.id)" class="aep-check">&#10003;</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.aep-root {
  position: relative;
  width: 100%;
}

.aep-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-bottom: 0.4rem;
}

.aep-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.2rem 0.5rem;
  border-radius: 6px;
  background: #e2e8f0;
  color: #0f172a;
  font-size: 0.85rem;
  max-width: 100%;
}

.aep-chip-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.aep-chip-sub {
  color: #475569;
  font-size: 0.78rem;
}

.aep-chip-remove {
  border: 0;
  background: transparent;
  color: #475569;
  cursor: pointer;
  font-size: 1rem;
  line-height: 1;
  padding: 0 0.15rem;
}

.aep-chip-remove:hover {
  color: #991b1b;
}

.aep-input {
  width: 100%;
}

.aep-dropdown {
  position: absolute;
  top: calc(100% + 2px);
  left: 0;
  right: 0;
  z-index: 40;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  box-shadow: 0 8px 20px rgba(15, 23, 42, 0.12);
  max-height: 240px;
  overflow-y: auto;
}

.aep-state {
  padding: 0.6rem 0.75rem;
  font-size: 0.85rem;
  color: #64748b;
}

.aep-error {
  color: #991b1b;
  background: #fef2f2;
}

.aep-option {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  border: 0;
  background: transparent;
  color: #0f172a;
  text-align: left;
  padding: 0.5rem 0.75rem;
  font-size: 0.88rem;
  cursor: pointer;
}

.aep-option:hover,
.aep-option.active {
  background: #f1f5f9;
}

.aep-option.selected {
  background: #eff6ff;
}

.aep-option-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.aep-option-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.aep-option-sub {
  font-size: 0.78rem;
  color: #64748b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.aep-thumb {
  width: 24px;
  height: 24px;
  object-fit: cover;
  border-radius: 4px;
  flex-shrink: 0;
}

.aep-check {
  color: #1d4ed8;
  font-weight: 700;
  font-size: 0.85rem;
}
</style>
