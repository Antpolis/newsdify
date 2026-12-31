<script setup lang="ts">
import { GetPrimaryTerm, type ContentDto } from "@newsdify/sdk/ui";

defineProps<{
  title?: string;
  articles: ContentDto[];
}>();
</script>

<template>
  <aside class="top-stories" :aria-label="title || 'Top Stories'">
    <h2 class="section-heading">{{ title || "Top Stories" }}</h2>
    <ul v-if="articles.length" class="top-stories-list">
      <li
        v-for="article in articles"
        :key="article.id || article.slug"
        class="top-stories-item"
      >
        <NLink :to="`/article/${article.slug}`" class="top-stories-link">
          {{ article.title }}
        </NLink>
        <div class="top-stories-meta">
          <NLink
            v-if="GetPrimaryTerm(article, 'category')"
            :to="`/category/${GetPrimaryTerm(article, 'category')?.slug}`"
            class="category-label"
          >
            {{ GetPrimaryTerm(article, "category")?.name }}
          </NLink>
          <span v-if="article.publishedAt" class="meta-date">
            <NDate :date="article.publishedAt" format="long" />
          </span>
        </div>
      </li>
    </ul>
    <p v-else class="empty-state">No top stories yet.</p>
  </aside>
</template>
