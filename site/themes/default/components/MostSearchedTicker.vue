<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { ContentDto } from "@newsdify/sdk/ui";

const props = defineProps<{
  label?: string;
  articles: ContentDto[];
}>();

const index = ref(0);
let timer: ReturnType<typeof setInterval> | null = null;

const current = computed(() => props.articles[index.value] ?? null);

function next() {
  if (props.articles.length <= 1) return;
  index.value = (index.value + 1) % props.articles.length;
}

function prev() {
  if (props.articles.length <= 1) return;
  index.value = (index.value - 1 + props.articles.length) % props.articles.length;
}

onMounted(() => {
  if (props.articles.length > 1) {
    timer = setInterval(next, 5000);
  }
});

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
});
</script>

<template>
  <div v-if="current" class="ticker-bar" role="region" :aria-label="label || 'Most searched'">
    <span class="ticker-badge">{{ label || "Most Searched" }}</span>
    <NLink :to="`/article/${current.slug}`" class="ticker-link">
      {{ current.title }}
    </NLink>
    <div v-if="articles.length > 1" class="ticker-controls">
      <button type="button" class="ticker-btn" aria-label="Previous story" @click="prev">&#8249;</button>
      <button type="button" class="ticker-btn" aria-label="Next story" @click="next">&#8250;</button>
    </div>
  </div>
</template>
