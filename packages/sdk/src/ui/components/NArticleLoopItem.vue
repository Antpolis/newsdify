<script setup lang="ts">
import { provide, toRef } from "vue";
import { NEWSDIFY_CURRENT_ARTICLE, type ContentDto } from "../types";

defineOptions({ name: "NArticleLoopItem" });

const props = defineProps<{
  article: ContentDto;
  index: number;
}>();

provide(NEWSDIFY_CURRENT_ARTICLE, toRef(props, "article"));
</script>

<template>
  <slot :content="article" :article="article" :index="index" />
</template>
