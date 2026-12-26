<script setup lang="ts">
import type { PublicBreadcrumbItem } from "../types";
import NLink from "./NLink.vue";

defineOptions({ name: "NBreadcrumb" });

defineProps<{
  items: PublicBreadcrumbItem[];
}>();
</script>

<template>
  <nav v-if="items.length > 0" aria-label="Breadcrumb" class="n-breadcrumb">
    <ol class="n-breadcrumb__list">
      <li
        v-for="(item, index) in items"
        :key="`${index}-${item.label}`"
        class="n-breadcrumb__item"
      >
        <NLink
          v-if="item.to && index < items.length - 1"
          :to="item.to"
          class="n-breadcrumb__link"
        >
          {{ item.label }}
        </NLink>
        <span
          v-else
          :aria-current="index === items.length - 1 ? 'page' : undefined"
          class="n-breadcrumb__current"
        >
          {{ item.label }}
        </span>
      </li>
    </ol>
  </nav>
</template>
