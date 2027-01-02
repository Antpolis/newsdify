<script setup lang="ts">
import { computed, ref, watch } from "vue";

export interface W3DataTableColumn {
  key: string;
  label: string;
  sortable?: boolean;
  align?: "left" | "center" | "right";
}

const props = withDefaults(
  defineProps<{
    columns: W3DataTableColumn[];
    rows: Record<string, unknown>[];
    rowKey?: string;
    loading?: boolean;
    emptyText?: string;
    searchable?: boolean;
    searchPlaceholder?: string;
    selectable?: boolean;
    selectedIds?: string[];
    serverSide?: boolean;
    total?: number;
    page?: number;
    perPage?: number;
    perPageOptions?: number[];
  }>(),
  {
    rowKey: "id",
    loading: false,
    emptyText: "No matching records found.",
    searchable: true,
    searchPlaceholder: "Search...",
    selectable: false,
    selectedIds: () => [],
    serverSide: false,
    total: 0,
    page: 1,
    perPage: 10,
    perPageOptions: () => [10, 25, 50, 100]
  }
);

const emit = defineEmits<{
  (e: "update:page", page: number): void;
  (e: "update:perPage", perPage: number): void;
  (e: "update:selectedIds", ids: string[]): void;
  (e: "search", query: string): void;
  (e: "sort", payload: { key: string; direction: "asc" | "desc" }): void;
}>();

const searchQuery = ref("");
const sortKey = ref("");
const sortDir = ref<"asc" | "desc">("asc");
const localPage = ref(props.page);
const localPerPage = ref(props.perPage);

watch(() => props.page, (val) => { localPage.value = val; });
watch(() => props.perPage, (val) => { localPerPage.value = val; });

const filteredRows = computed(() => {
  if (props.serverSide) return props.rows;
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return props.rows;
  return props.rows.filter((row) =>
    props.columns.some((col) => String(row[col.key] ?? "").toLowerCase().includes(q))
  );
});

const sortedRows = computed(() => {
  if (props.serverSide || !sortKey.value) return filteredRows.value;
  const key = sortKey.value;
  const dir = sortDir.value === "asc" ? 1 : -1;
  return [...filteredRows.value].sort((a, b) => {
    const av = String(a[key] ?? "").toLowerCase();
    const bv = String(b[key] ?? "").toLowerCase();
    return av.localeCompare(bv, undefined, { numeric: true }) * dir;
  });
});

const effectiveTotal = computed(() => (props.serverSide ? props.total : sortedRows.value.length));
const totalPages = computed(() => Math.max(1, Math.ceil(effectiveTotal.value / localPerPage.value)));
const currentPage = computed(() => Math.min(Math.max(1, localPage.value), totalPages.value));

const visibleRows = computed(() => {
  if (props.serverSide) return props.rows;
  const start = (currentPage.value - 1) * localPerPage.value;
  return sortedRows.value.slice(start, start + localPerPage.value);
});

const rangeStart = computed(() =>
  effectiveTotal.value === 0 ? 0 : (currentPage.value - 1) * localPerPage.value + 1
);
const rangeEnd = computed(() =>
  Math.min(effectiveTotal.value, currentPage.value * localPerPage.value)
);

const allVisibleSelected = computed(() => {
  if (!props.selectable || visibleRows.value.length === 0) return false;
  return visibleRows.value.every((row) => props.selectedIds.includes(String(row[props.rowKey])));
});

function toggleSort(col: W3DataTableColumn) {
  if (!col.sortable) return;
  if (sortKey.value === col.key) {
    sortDir.value = sortDir.value === "asc" ? "desc" : "asc";
  } else {
    sortKey.value = col.key;
    sortDir.value = "asc";
  }
  emit("sort", { key: sortKey.value, direction: sortDir.value });
}

function onSearchInput() {
  localPage.value = 1;
  emit("search", searchQuery.value);
}

function setPage(next: number) {
  const clamped = Math.min(Math.max(1, next), totalPages.value);
  localPage.value = clamped;
  emit("update:page", clamped);
}

function onPerPageChange(event: Event) {
  const next = Number((event.target as HTMLSelectElement).value);
  if (Number.isInteger(next) && next > 0) {
    localPerPage.value = next;
    localPage.value = 1;
    emit("update:perPage", next);
  }
}

function toggleSelectAll() {
  const visibleIds = visibleRows.value.map((r) => String(r[props.rowKey]));
  if (allVisibleSelected.value) {
    emit("update:selectedIds", props.selectedIds.filter((id) => !visibleIds.includes(id)));
  } else {
    const merged = Array.from(new Set([...props.selectedIds, ...visibleIds]));
    emit("update:selectedIds", merged);
  }
}

function toggleRow(row: Record<string, unknown>) {
  const id = String(row[props.rowKey]);
  const exists = props.selectedIds.includes(id);
  emit(
    "update:selectedIds",
    exists ? props.selectedIds.filter((x) => x !== id) : [...props.selectedIds, id]
  );
}
</script>

<template>
  <div class="w3-datatable">
    <div class="w3-dt-toolbar">
      <div class="w3-dt-left">
        <label class="w3-dt-length">
          <span>Show</span>
          <select :value="localPerPage" aria-label="Entries per page" @change="onPerPageChange">
            <option v-for="opt in perPageOptions" :key="opt" :value="opt">{{ opt }}</option>
          </select>
          <span>entries</span>
        </label>
        <slot name="toolbar" />
      </div>

      <div v-if="searchable" class="w3-dt-search">
        <input
          v-model="searchQuery"
          type="search"
          :placeholder="searchPlaceholder"
          aria-label="Search table"
          @input="onSearchInput"
        />
      </div>
    </div>

    <div v-if="loading" class="muted" style="padding: 1rem 0;">Loading...</div>
    <div v-else-if="visibleRows.length === 0" class="muted" style="padding: 1rem 0;">
      {{ emptyText }}
    </div>
    <div v-else class="table-wrap">
      <table>
        <thead>
          <tr>
            <th v-if="selectable" style="width: 38px; text-align: center;">
              <input
                type="checkbox"
                style="width: auto;"
                :checked="allVisibleSelected"
                aria-label="Select all rows"
                @change="toggleSelectAll"
              />
            </th>
            <th
              v-for="col in columns"
              :key="col.key"
              :class="{ 'w3-dt-sortable': col.sortable }"
              :style="col.align ? { textAlign: col.align } : undefined"
              @click="toggleSort(col)"
            >
              <span>{{ col.label }}</span>
              <span v-if="col.sortable" class="w3-dt-sort-icon" aria-hidden="true">
                {{ sortKey === col.key ? (sortDir === "asc" ? "▲" : "▼") : "⇅" }}
              </span>
            </th>
            <th v-if="$slots.actions" style="text-align: right;">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, idx) in visibleRows" :key="String(row[rowKey] ?? idx)">
            <td v-if="selectable" style="text-align: center;">
              <input
                type="checkbox"
                style="width: auto;"
                :checked="selectedIds.includes(String(row[rowKey]))"
                :aria-label="`Select row ${idx + 1}`"
                @change="toggleRow(row)"
              />
            </td>
            <td
              v-for="col in columns"
              :key="col.key"
              :style="col.align ? { textAlign: col.align } : undefined"
            >
              <slot :name="`cell-${col.key}`" :row="row" :value="row[col.key]">
                {{ row[col.key] ?? "-" }}
              </slot>
            </td>
            <td v-if="$slots.actions" style="text-align: right;">
              <div class="actions" style="justify-content: flex-end;">
                <slot name="actions" :row="row" />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="w3-dt-footer">
      <div class="muted">
        Showing {{ rangeStart }} to {{ rangeEnd }} of {{ effectiveTotal }} entries
      </div>
      <div class="w3-dt-pages">
        <button
          type="button"
          class="w3-dt-page-btn"
          :disabled="currentPage <= 1 || loading"
          aria-label="Previous page"
          @click="setPage(currentPage - 1)"
        >
          ‹
        </button>
        <span class="w3-dt-page-indicator">{{ currentPage }} / {{ totalPages }}</span>
        <button
          type="button"
          class="w3-dt-page-btn"
          :disabled="currentPage >= totalPages || loading"
          aria-label="Next page"
          @click="setPage(currentPage + 1)"
        >
          ›
        </button>
      </div>
    </div>
  </div>
</template>
