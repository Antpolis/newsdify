<script setup lang="ts">
import { GetCoverMedia, GetPrimaryTerm, type ContentDto } from "@newsdify/sdk/ui";

defineProps<{
  leftHeading?: string;
  centerHeading?: string;
  rightHeading?: string;
  leftArticles: ContentDto[];
  featured: ContentDto | null;
  rightArticles: ContentDto[];
}>();
</script>

<template>
  <section
    v-if="featured || leftArticles.length || rightArticles.length"
    class="showcase-grid"
    aria-label="Featured showcase"
  >
    <div class="showcase-side">
      <h2 class="section-heading-left">{{ leftHeading || "Editor's Picks" }}</h2>
      <ul class="showcase-list">
        <li
          v-for="article in leftArticles"
          :key="article.id || article.slug"
          class="showcase-item"
        >
          <NLink :to="`/article/${article.slug}`" class="showcase-item-title">
            {{ article.title }}
          </NLink>
          <div class="flex items-center flex-wrap gap-2">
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
    </div>

    <div class="showcase-center">
      <h2 class="section-heading-left">{{ centerHeading || "Spotlight" }}</h2>
      <NLink
        v-if="featured"
        :to="`/article/${featured.slug}`"
        class="showcase-featured"
      >
        <NImage
          v-if="GetCoverMedia(featured)"
          :media="GetCoverMedia(featured)"
          :alt="GetCoverMedia(featured)?.alt || featured.title"
          class="showcase-featured-img"
        />
        <div v-else class="showcase-featured-img" aria-hidden="true" />
        <h3 class="showcase-featured-title">{{ featured.title }}</h3>
        <div class="flex items-center flex-wrap gap-2.5">
          <span v-if="GetPrimaryTerm(featured, 'category')" class="category-label">
            {{ GetPrimaryTerm(featured, "category")?.name }}
          </span>
          <span v-if="featured.publishedAt" class="meta-date">
            <NDate :date="featured.publishedAt" format="long" />
          </span>
        </div>
        <p v-if="featured.excerpt" class="showcase-featured-excerpt">
          {{ featured.excerpt }}
        </p>
      </NLink>
    </div>

    <div class="showcase-side">
      <h2 class="section-heading-left">{{ rightHeading || "More Stories" }}</h2>
      <ul class="showcase-list">
        <li
          v-for="article in rightArticles"
          :key="article.id || article.slug"
          class="showcase-item"
        >
          <NLink :to="`/article/${article.slug}`" class="showcase-item-title">
            {{ article.title }}
          </NLink>
          <div class="flex items-center flex-wrap gap-2">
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
    </div>
  </section>
</template>
