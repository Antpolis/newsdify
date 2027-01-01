<script setup lang="ts">
import type { ContentDto } from "../types";
import NArticleLoop from "./NArticleLoop.vue";
import NArticleCard from "./NArticleCard.vue";

defineOptions({ name: "NArticleList" });

defineProps<{
  articles?: ContentDto[];
}>();
</script>

<template>
  <div class="n-article-list">
    <NArticleLoop v-slot="{ article }" :articles="articles">
      <slot name="item" :article="article">
        <NArticleCard />
      </slot>
    </NArticleLoop>
  </div>
</template>
