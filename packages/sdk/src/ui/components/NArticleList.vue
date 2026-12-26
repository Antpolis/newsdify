<script setup lang="ts">
import type { PublicArticleSummary } from "../types";
import NLink from "./NLink.vue";
import NImage from "./NImage.vue";
import NDate from "./NDate.vue";

defineOptions({ name: "NArticleList" });

defineProps<{
  articles: PublicArticleSummary[];
}>();
</script>

<template>
  <div class="n-article-list">
    <article
      v-for="article in articles"
      :key="article.id || article.slug"
      class="n-article-list__item"
    >
      <slot name="item" :article="article">
        <NLink v-if="article.cover" :to="`/article/${article.slug}`" class="n-article-list__cover">
          <NImage :media="article.cover" :alt="article.cover.alt || article.title" />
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
      </slot>
    </article>
  </div>
</template>
