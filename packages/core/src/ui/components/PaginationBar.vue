<script setup lang="ts">
import { computed } from "vue";

const props = withDefaults(
  defineProps<{
    page: number;
    perPage: number;
    total: number;
    totalPages: number;
    loading?: boolean;
    perPageOptions?: number[];
  }>(),
  {
    loading: false,
    perPageOptions: () => [25, 50, 100]
  }
);

const emit = defineEmits<{
  (e: "update:page", page: number): void;
  (e: "update:perPage", perPage: number): void;
}>();

const safeTotalPages = computed(() => Math.max(1, props.totalPages || 1));
const canPrev = computed(() => !props.loading && props.page > 1);
const canNext = computed(() => !props.loading && props.page < safeTotalPages.value);

function onPerPageChange(event: Event) {
  const select = event.target as HTMLSelectElement;
  const next = Number(select.value);
  if (Number.isInteger(next) && next > 0) {
    emit("update:perPage", next);
  }
}

function goPrev() {
  if (canPrev.value) {
    emit("update:page", props.page - 1);
  }
}

function goNext() {
  if (canNext.value) {
    emit("update:page", props.page + 1);
  }
}
</script>

<template>
  <nav class="pagination-bar" aria-label="Pagination">
    <span class="pagination-total muted">{{ total }} total</span>

    <div class="pagination-controls">
      <label class="pagination-per-page muted">
        <span>Per page</span>
        <select
          :value="perPage"
          :disabled="loading"
          aria-label="Items per page"
          @change="onPerPageChange"
        >
          <option v-for="option in perPageOptions" :key="option" :value="option">
            {{ option }}
          </option>
        </select>
      </label>

      <button type="button" class="btn btn-sm" :disabled="!canPrev" @click="goPrev">
        Previous
      </button>

      <span class="pagination-indicator muted">
        Page {{ page }} of {{ safeTotalPages }}
      </span>

      <button type="button" class="btn btn-sm" :disabled="!canNext" @click="goNext">
        Next
      </button>
    </div>
  </nav>
</template>

<style scoped>
.pagination-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  margin-top: 1rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--border);
  font-size: 0.9rem;
}

.pagination-controls {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.pagination-per-page {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  margin-right: 0.5rem;
}

.pagination-per-page select {
  width: auto;
  padding: 0.25rem 0.45rem;
  font-size: 0.85rem;
}

.pagination-indicator {
  white-space: nowrap;
  padding: 0 0.25rem;
}
</style>
