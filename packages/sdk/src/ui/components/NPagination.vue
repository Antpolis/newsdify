<script setup lang="ts">
import { computed } from "vue";
import { BuildPaginationLinks } from "../helpers";
import NLink from "./NLink.vue";

defineOptions({ name: "NPagination" });

const props = defineProps<{
  page: number;
  totalPages: number;
  basePath: string;
}>();

const links = computed(() =>
  BuildPaginationLinks(
    { page: props.page, perPage: 1, total: props.totalPages, totalPages: props.totalPages },
    props.basePath
  )
);
</script>

<template>
  <nav v-if="totalPages > 1" aria-label="Pagination" class="n-pagination">
    <NLink v-if="links.prevUrl" :to="links.prevUrl" class="n-pagination__prev" rel="prev">
      Previous
    </NLink>
    <ul class="n-pagination__list">
      <li v-for="item in links.pages" :key="item.page" class="n-pagination__item">
        <span v-if="item.isCurrent" aria-current="page" class="n-pagination__current">
          {{ item.page }}
        </span>
        <NLink v-else :to="item.url" class="n-pagination__link">{{ item.page }}</NLink>
      </li>
    </ul>
    <NLink v-if="links.nextUrl" :to="links.nextUrl" class="n-pagination__next" rel="next">
      Next
    </NLink>
  </nav>
</template>
