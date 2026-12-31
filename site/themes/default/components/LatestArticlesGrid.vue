<script setup lang="ts">
import { GetCoverMedia, GetPrimaryTerm, type ContentDto } from "@newsdify/sdk/ui";

defineProps<{
  title?: string;
  articles: ContentDto[];
}>();
</script>

<template>
  <section class="article-grid-section" :aria-label="title || 'Latest articles'">
    <h2 v-if="title" class="section-heading">{{ title }}</h2>
    <div v-if="articles.length" class="article-grid">
      <article
        v-for="article in articles"
        :key="article.id || article.slug"
        class="article-card"
      >
        <NLink :to="`/article/${article.slug}`" class="article-card-media">
          <NImage
            v-if="GetCoverMedia(article)"
            :media="GetCoverMedia(article)"
            :alt="GetCoverMedia(article)?.alt || article.title"
          />
          <div v-else class="article-card-placeholder" aria-hidden="true" />
        </NLink>
        <div class="article-card-body">
          <h3 class="article-card-title">
            <NLink :to="`/article/${article.slug}`">{{ article.title }}</NLink>
          </h3>
          <div class="article-card-meta">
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
          <p v-if="article.excerpt" class="article-card-excerpt">
            {{ article.excerpt }}
          </p>
        </div>
      </article>
    </div>
    <p v-else class="empty-state">No articles published yet.</p>
  </section>
</template>
