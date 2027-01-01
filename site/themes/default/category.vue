<script setup lang="ts">
import { computed } from "vue";
import { BuildBreadcrumbs, IsTermContext, UseSeoMeta, UseUiContext } from "@newsdify/sdk/ui";

const ctx = UseUiContext();
UseSeoMeta();

const term = computed(() => (IsTermContext(ctx) ? ctx.data : null));
const articles = computed(() => (IsTermContext(ctx) ? ctx.items : []));
const pagination = computed(() => (IsTermContext(ctx) ? ctx.pagination : undefined));
const breadcrumbs = computed(() => BuildBreadcrumbs(ctx));
const basePath = computed(() => (term.value ? `/${term.value.taxonomy}/${term.value.slug}` : "/"));
</script>

<template>
  <section v-if="term" class="nd-category">
    <NBreadcrumb
      :items="breadcrumbs"
      class="nd-breadcrumb"
    />

    <header class="nd-category-header">
      <h1 class="nd-category-title">{{ term.name }}</h1>
      <p v-if="term.description" class="nd-category-desc">{{ term.description }}</p>
    </header>

    <div class="n-article-list">
      <NArticleLoop :articles="articles">
        <NArticleCard />
        <template #empty>
          <p class="nd-empty">No articles in this category yet.</p>
        </template>
      </NArticleLoop>
    </div>

    <NPagination
      v-if="pagination && pagination.totalPages > 1"
      :page="pagination.page"
      :total-pages="pagination.totalPages"
      :base-path="basePath"
      class="nd-pagination"
    />
  </section>
</template>

<style scoped>
.nd-breadcrumb {
  margin-bottom: 1rem;
  font-size: 0.875rem;
  color: #6b7280;
}

.nd-category-header {
  margin-bottom: 2rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid #e5e7eb;
}

.nd-category-title {
  margin: 0 0 0.5rem;
  font-size: 2rem;
  font-weight: 800;
  color: #111827;
}

.nd-category-desc {
  margin: 0;
  color: #4b5563;
}

.nd-empty {
  color: #6b7280;
  padding: 2rem 0;
}

.nd-pagination {
  margin-top: 2rem;
}
</style>
