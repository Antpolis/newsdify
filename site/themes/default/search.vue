<script setup lang="ts">
import { computed } from "vue";
import { UseSeoMeta, UseUiContext } from "@newsdify/sdk/ui";
import LatestArticlesGrid from "./components/LatestArticlesGrid.vue";

const ctx = UseUiContext();
UseSeoMeta();

const query = computed(() => {
  const url = ctx.requestUrl || "";
  const idx = url.indexOf("?");
  if (idx === -1) return "";
  return new URLSearchParams(url.slice(idx + 1)).get("q")?.trim() ?? "";
});

const articles = computed(() => ("items" in ctx && Array.isArray(ctx.items) ? ctx.items : []));
const pagination = computed(() => ("pagination" in ctx ? ctx.pagination : undefined));
</script>

<template>
  <section class="nd-search">
    <header class="page-header">
      <h1 class="header1">Search</h1>
      <form action="/search" method="GET" class="search-form" role="search">
        <input
          type="search"
          name="q"
          :value="query"
          placeholder="Search articles..."
          aria-label="Search articles"
          class="search-input"
        />
        <button type="submit" class="search-button">Search</button>
      </form>
      <p v-if="query" class="page-subtitle">
        {{ articles.length ? `Results for "${query}"` : `No articles found for "${query}".` }}
      </p>
    </header>

    <LatestArticlesGrid v-if="articles.length" :articles="articles" />
    <p v-else-if="!query" class="empty-state">Enter a keyword to search published articles.</p>

    <div v-if="pagination && pagination.totalPages > 1" class="pagination-wrap">
      <NPagination
        :page="pagination.page"
        :total-pages="pagination.totalPages"
        base-path="/search"
      />
      <p class="pagination-info">
        Page {{ pagination.page }} of {{ pagination.totalPages }}
      </p>
    </div>
  </section>
</template>
