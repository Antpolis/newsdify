<script setup lang="ts">
import { computed, inject } from "vue";
import { N_CURRENT_ARTICLE } from "../types";
import { GetCoverMedia } from "../helpers";
import NLink from "./NLink.vue";
import NImage from "./NImage.vue";
import NDate from "./NDate.vue";

defineOptions({ name: "NArticleCard" });

const article = inject(N_CURRENT_ARTICLE, null);
const cover = computed(() => (article?.value ? GetCoverMedia(article.value) : null));
</script>

<template>
  <article v-if="article" class="n-article-list__item">
    <NLink
      v-if="cover"
      :to="`/article/${article.slug}`"
      class="n-article-list__cover"
    >
      <NImage
        :media="cover"
        :alt="cover.alt || article.title"
      />
    </NLink>
    <div class="n-article-list__body">
      <h2 class="n-article-list__title">
        <NLink :to="`/article/${article.slug}`">{{ article.title }}</NLink>
      </h2>
      <p v-if="article.excerpt" class="n-article-list__excerpt">
        {{ article.excerpt }}
      </p>
      <div v-if="article.publishedAt" class="n-article-list__meta">
        <NDate :date="article.publishedAt" />
      </div>
    </div>
  </article>
</template>
