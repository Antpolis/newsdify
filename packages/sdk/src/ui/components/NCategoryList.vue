<script setup lang="ts">
import { computed } from "vue";
import type { TermDto } from "../types";
import NLink from "./NLink.vue";

defineOptions({ name: "NCategoryList" });

const props = withDefaults(
  defineProps<{
    categories: TermDto[];
    parent?: string | number | null;
    hasArticle?: boolean;
  }>(),
  {
    hasArticle: true
  }
);

const filteredCategories = computed(() => {
  let list = props.categories;

  if (props.parent !== undefined) {
    const isTopLevel =
      props.parent === null ||
      props.parent === "" ||
      props.parent === 0 ||
      props.parent === "0";

    if (isTopLevel) {
      list = list.filter((category) => !category.parentId);
    } else {
      const target = String(props.parent);
      const matchedParent = props.categories.find(
        (category) => category.id === target || category.slug === target
      );
      const targetParentId = matchedParent?.id ?? target;
      list = list.filter((category) => category.parentId === targetParentId);
    }
  }

  if (props.hasArticle) {
    list = list.filter(
      (category) => typeof category.articleCount !== "number" || category.articleCount > 0
    );
  }

  return list;
});
</script>

<template>
  <ul class="n-category-list">
    <li
      v-for="category in filteredCategories"
      :key="category.id || category.slug"
      class="n-category-list__item"
    >
      <NLink :to="`/category/${category.slug}`">{{ category.name }}</NLink>
    </li>
  </ul>
</template>
