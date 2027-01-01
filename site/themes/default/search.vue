<script setup lang="ts">
import { computed } from "vue";
import { UseSeoMeta, UseUiContext } from "@newsdify/sdk/ui";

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
    <header class="nd-search-header">
      <h1 class="nd-search-title">Search</h1>
      <form action="/search" method="GET" class="nd-search-form" role="search">
        <input
          type="search"
          name="q"
          :value="query"
          placeholder="Search articles..."
          aria-label="Search articles"
          class="nd-search-input"
        />
        <button type="submit" class="nd-search-button">Search</button>
      </form>
      <p v-if="query" class="nd-search-summary">
        {{ articles.length ? `Results for "${query}"` : `No articles found for "${query}".` }}
      </p>
    </header>

    <div class="n-article-list nd-feed">
      <NArticleLoop :articles="articles">
        <NArticleCard />
        <template #empty>
          <p v-if="!query" class="nd-empty">Enter a keyword to search published articles.</p>
        </template>
      </NArticleLoop>
    </div>

    <NPagination
      v-if="pagination && pagination.totalPages > 1"
      :page="pagination.page"
      :total-pages="pagination.totalPages"
      base-path="/search"
      class="nd-pagination"
    />
  </section>
</template>

<style scoped>
.nd-search-header {
  margin-bottom: 2rem;
  padding-bottom: 1.5rem;
  border-bottom: 1px solid #e5e7eb;
}

.nd-search-title {
  margin: 0 0 1rem;
  font-size: 2rem;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: #111827;
}

.nd-search-form {
  display: flex;
  gap: 0.5rem;
  max-width: 32rem;
}

.nd-search-input {
  flex: 1;
  padding: 0.625rem 0.875rem;
  border: 1px solid #d1d5db;
  border-radius: 0.375rem;
  font-size: 1rem;
}

.nd-search-button {
  padding: 0.625rem 1.25rem;
  background: #111827;
  color: #ffffff;
  border: none;
  border-radius: 0.375rem;
  font-size: 1rem;
  font-weight: 600;
  cursor: pointer;
}

.nd-search-summary {
  margin: 1rem 0 0;
  color: #4b5563;
}

.nd-empty {
  color: #6b7280;
  padding: 1rem 0;
}

.nd-pagination {
  margin-top: 2rem;
}
</style>
