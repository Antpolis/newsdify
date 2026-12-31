<script setup lang="ts">
import { computed } from "vue";
import { BuildBreadcrumbs, IsTermContext, UseSeoMeta, UseUiContext } from "@newsdify/sdk/ui";
import LatestArticlesGrid from "./components/LatestArticlesGrid.vue";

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
      class="breadcrumb-nav"
    />

    <header class="page-header">
      <h1 class="header1">{{ term.name }}</h1>
      <p v-if="term.description" class="page-subtitle">{{ term.description }}</p>
    </header>

    <LatestArticlesGrid v-if="articles.length" :articles="articles" />
    <p v-else class="empty-state">No articles in this category yet.</p>

    <div v-if="pagination && pagination.totalPages > 1" class="pagination-wrap">
      <NPagination
        :page="pagination.page"
        :total-pages="pagination.totalPages"
        :base-path="basePath"
      />
      <p class="pagination-info">
        Page {{ pagination.page }} of {{ pagination.totalPages }}
      </p>
    </div>
  </section>
</template>
