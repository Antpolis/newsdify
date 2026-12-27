<script setup lang="ts">
import { computed } from "vue";
import {
  BuildBreadcrumbs,
  GetCoverMedia,
  GetPrimaryTerm,
  IsContentContext,
  UseSeoMeta,
  UseUiContext
} from "@newsdify/sdk/ui";

const ctx = UseUiContext();
UseSeoMeta();

const article = computed(() => (IsContentContext(ctx) ? ctx.data : null));
const coverMedia = computed(() => (article.value ? GetCoverMedia(article.value) : null));
const primaryCategory = computed(() =>
  article.value ? GetPrimaryTerm(article.value, "category") : null
);
const breadcrumbs = computed(() => BuildBreadcrumbs(ctx));
</script>

<template>
  <article v-if="article" class="nd-article">
    <NBreadcrumb
      :items="breadcrumbs"
      class="nd-breadcrumb"
    />

    <header class="nd-article-header">
      <h1 class="nd-article-title">{{ article.title }}</h1>
      <div class="nd-article-meta">
        <NDate v-if="article.publishedAt" :date="article.publishedAt" format="long" />
        <NLink
          v-if="primaryCategory"
          :to="'/category/' + primaryCategory.slug"
          class="nd-article-cat"
        >
          {{ primaryCategory.name }}
        </NLink>
      </div>
      <p v-if="article.excerpt" class="nd-article-excerpt">{{ article.excerpt }}</p>
    </header>

    <figure v-if="coverMedia" class="nd-article-cover">
      <NImage :media="coverMedia" :alt="coverMedia.altText || article.title" />
    </figure>

    <NRichContent :html="article.body" class="nd-article-body" />
  </article>
</template>

<style scoped>
.nd-article {
  max-width: 720px;
  margin: 0 auto;
}

.nd-breadcrumb {
  margin-bottom: 1.25rem;
  font-size: 0.875rem;
  color: #6b7280;
}

.nd-article-header {
  margin-bottom: 1.75rem;
}

.nd-article-title {
  margin: 0 0 0.75rem;
  font-size: 2.25rem;
  font-weight: 800;
  line-height: 1.2;
  letter-spacing: -0.025em;
  color: #111827;
}

.nd-article-meta {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  font-size: 0.9rem;
  color: #6b7280;
  margin-bottom: 1rem;
}

.nd-article-cat {
  color: #2563eb;
  text-decoration: none;
  font-weight: 500;
}

.nd-article-excerpt {
  margin: 0;
  font-size: 1.15rem;
  color: #374151;
}

.nd-article-cover {
  margin: 0 0 2rem;
}

.nd-article-cover :deep(img) {
  width: 100%;
  height: auto;
  border-radius: 8px;
  display: block;
}

.nd-article-body {
  font-size: 1.05rem;
  line-height: 1.75;
  color: #1f2937;
}
</style>
