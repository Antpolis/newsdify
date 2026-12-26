<script setup lang="ts">
import type { PublicTermSummary } from "../types";
import NLink from "./NLink.vue";

defineOptions({ name: "NCategoryList" });

defineProps<{
  categories: PublicTermSummary[];
}>();
</script>

<template>
  <ul class="n-category-list">
    <li
      v-for="category in categories"
      :key="category.id || category.slug"
      class="n-category-list__item"
    >
      <NLink :to="`/category/${category.slug}`">{{ category.name }}</NLink>
    </li>
  </ul>
</template>
