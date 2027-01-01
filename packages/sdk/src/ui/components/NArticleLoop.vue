<script setup lang="ts">
import { computed, inject } from "vue";
import { NEWSDIFY_UI_CONTEXT, type ContentDto } from "../types";
import NArticleLoopItem from "./NArticleLoopItem.vue";

defineOptions({ name: "NArticleLoop" });

const props = defineProps<{
  articles?: ContentDto[];
}>();

const uiContext = inject(NEWSDIFY_UI_CONTEXT, null);

const items = computed<ContentDto[]>(() => {
  if (props.articles) return props.articles;
  if (uiContext && "items" in uiContext && Array.isArray(uiContext.items)) {
    return uiContext.items;
  }
  return [];
});
</script>

<template>
  <template v-if="items.length > 0">
    <NArticleLoopItem
      v-for="(article, index) in items"
      :key="article.id || article.slug || index"
      :article="article"
      :index="index"
    >
      <slot :content="article" :article="article" :index="index" />
    </NArticleLoopItem>
  </template>
  <slot v-else name="empty" />
</template>
