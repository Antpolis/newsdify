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
const authorName = computed(() => {
  const current = article.value as
    | (NonNullable<typeof article.value> & {
        author?: { displayName?: string | null; name?: string | null; username?: string | null } | string | null;
        authorName?: string | null;
      })
    | null;
  if (!current) return "";
  if (typeof current.author === "string" && current.author.trim()) {
    return current.author.trim();
  }
  if (current.author && typeof current.author === "object") {
    return current.author.displayName || current.author.name || current.author.username || "";
  }
  return current.authorName || "";
});
const tags = computed(() =>
  (article.value?.terms ?? []).filter((term) => term.taxonomy === "tag")
);
const breadcrumbs = computed(() => BuildBreadcrumbs(ctx));
</script>

<template>
  <article v-if="article" class="article">
    <NBreadcrumb
      :items="breadcrumbs"
      class="breadcrumb-nav"
    />

    <figure v-if="coverMedia" class="feature-image">
      <NImage :media="coverMedia" :alt="coverMedia.alt || article.title" />
    </figure>

    <header class="article-header">
      <h1 class="header1">{{ article.title }}</h1>
      <div class="article-meta">
        <span v-if="authorName" class="article-author nd-article-author">{{ authorName }}</span>
        <NDate v-if="article.publishedAt" :date="article.publishedAt" format="long" />
        <NLink
          v-if="primaryCategory"
          :to="'/category/' + primaryCategory.slug"
          class="article-category"
        >
          {{ primaryCategory.name }}
        </NLink>
      </div>
      <p v-if="article.excerpt" class="article-excerpt">{{ article.excerpt }}</p>
    </header>

    <NRichContent :html="article.body" class="content-body" />

    <footer v-if="tags.length" class="article-tags">
      <ul class="tag-list" aria-label="Tags">
        <li v-for="tag in tags" :key="tag.id">
          <NLink :to="'/tag/' + tag.slug" class="tag-pill">#{{ tag.name }}</NLink>
        </li>
      </ul>
    </footer>
  </article>
</template>
