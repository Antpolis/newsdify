<script setup lang="ts">
import { computed } from "vue";
import { UseSeoMeta, UseUiContext } from "@newsdify/sdk/ui";

const ctx = UseUiContext();
UseSeoMeta();

const articles = computed(() => ("items" in ctx && Array.isArray(ctx.items) ? ctx.items : []));
const pagination = computed(() => ("pagination" in ctx ? ctx.pagination : undefined));
</script>

<template>
  <section class="nd-home">
    <header class="nd-hero">
      <h1 class="nd-hero-title">{{ ctx.site.name }}</h1>
      <p class="nd-hero-subtitle">Latest stories and updates.</p>
    </header>

    <div class="n-article-list nd-feed">
      <NArticleLoop :articles="articles">
        <NArticleCard />
        <template #empty>
          <p class="nd-empty">No articles published yet.</p>
        </template>
      </NArticleLoop>
    </div>

    <NPagination
      v-if="pagination && pagination.totalPages > 1"
      :page="pagination.page"
      :total-pages="pagination.totalPages"
      base-path="/"
      class="nd-pagination"
    />
  </section>
</template>

<style scoped>
.nd-hero {
  margin-bottom: 2rem;
  padding-bottom: 1.5rem;
  border-bottom: 1px solid #e5e7eb;
}

.nd-hero-title {
  margin: 0 0 0.5rem;
  font-size: 2rem;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: #111827;
}

.nd-hero-subtitle {
  margin: 0;
  color: #4b5563;
  font-size: 1.05rem;
}

.nd-empty {
  color: #6b7280;
  padding: 2rem 0;
}

.nd-pagination {
  margin-top: 2rem;
}
</style>
