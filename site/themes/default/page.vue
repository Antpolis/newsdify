<script setup lang="ts">
import { computed } from "vue";
import { BuildBreadcrumbs, IsContentContext, UseSeoMeta, UseUiContext } from "@newsdify/sdk/ui";

const ctx = UseUiContext();
UseSeoMeta();

const page = computed(() => (IsContentContext(ctx) ? ctx.data : null));
const breadcrumbs = computed(() => BuildBreadcrumbs(ctx));
</script>

<template>
  <article v-if="page" class="article">
    <NBreadcrumb
      :items="breadcrumbs"
      class="breadcrumb-nav"
    />

    <header class="page-header">
      <h1 class="header1">{{ page.title }}</h1>
    </header>

    <NRichContent :html="page.body" class="content-body" />
  </article>
</template>
