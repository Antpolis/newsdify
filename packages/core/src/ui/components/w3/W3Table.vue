<script setup lang="ts">
export interface W3TableColumn {
  key: string;
  label: string;
  align?: "left" | "center" | "right";
}

withDefaults(
  defineProps<{
    columns: W3TableColumn[];
    rows: Record<string, unknown>[];
    rowKey?: string;
    loading?: boolean;
    emptyText?: string;
  }>(),
  {
    rowKey: "id",
    loading: false,
    emptyText: "No records found."
  }
);
</script>

<template>
  <div v-if="loading" class="muted">Loading...</div>
  <div v-else-if="rows.length === 0" class="muted">{{ emptyText }}</div>
  <div v-else class="table-wrap">
    <table>
      <thead>
        <tr>
          <th
            v-for="col in columns"
            :key="col.key"
            :style="col.align ? { textAlign: col.align } : undefined"
          >
            {{ col.label }}
          </th>
          <th v-if="$slots.actions" style="text-align: right;">Actions</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, idx) in rows" :key="String(row[rowKey] ?? idx)">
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
</template>
