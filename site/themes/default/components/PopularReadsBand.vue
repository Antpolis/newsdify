<script setup lang="ts">
import { GetPrimaryTerm, type ContentDto } from "@newsdify/sdk/ui";

defineProps<{
  title?: string;
  articles: ContentDto[];
}>();
</script>

<template>
  <section v-if="articles.length" class="popular-band" :aria-label="title || 'Popular Reads'">
    <h2 class="section-heading">{{ title || "Popular Reads" }}</h2>
    <div class="popular-grid">
      <article
        v-for="article in articles"
        :key="article.id || article.slug"
        class="popular-item"
      >
        <NLink :to="`/article/${article.slug}`" class="popular-title">
          {{ article.title }}
        </NLink>
        <div class="popular-meta">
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
      </article>
    </div>
  </section>
</template>
