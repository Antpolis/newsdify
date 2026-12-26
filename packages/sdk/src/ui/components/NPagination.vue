<script setup lang="ts">
import { computed } from "vue";
import NLink from "./NLink.vue";

defineOptions({ name: "NPagination" });

const props = defineProps<{
  page: number;
  totalPages: number;
  basePath: string;
}>();

function pageUrl(targetPage: number): string {
  const base = props.basePath || "/";
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}page=${targetPage}`;
}

const hasPrev = computed(() => props.page > 1);
const hasNext = computed(() => props.page < props.totalPages);
const pages = computed(() => {
  const list: number[] = [];
  for (let i = 1; i <= props.totalPages; i += 1) {
    list.push(i);
  }
  return list;
});
</script>

<template>
  <nav v-if="totalPages > 1" aria-label="Pagination" class="n-pagination">
    <NLink v-if="hasPrev" :to="pageUrl(page - 1)" class="n-pagination__prev" rel="prev">
      Previous
    </NLink>
    <ul class="n-pagination__list">
      <li v-for="p in pages" :key="p" class="n-pagination__item">
        <span v-if="p === page" aria-current="page" class="n-pagination__current">{{ p }}</span>
        <NLink v-else :to="pageUrl(p)" class="n-pagination__link">{{ p }}</NLink>
      </li>
    </ul>
    <NLink v-if="hasNext" :to="pageUrl(page + 1)" class="n-pagination__next" rel="next">
      Next
    </NLink>
  </nav>
</template>
