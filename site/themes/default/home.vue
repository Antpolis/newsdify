<script setup lang="ts">
import { computed } from "vue";
import { UseSeoMeta, UseUiContext } from "@newsdify/sdk/ui";
import LatestArticlesSlider from "./components/LatestArticlesSlider.vue";
import TopStoriesList from "./components/TopStoriesList.vue";
import NewsletterBanner from "./components/NewsletterBanner.vue";
import MostSearchedTicker from "./components/MostSearchedTicker.vue";
import CategoryShowcase from "./components/CategoryShowcase.vue";
import PopularReadsBand from "./components/PopularReadsBand.vue";
import LatestArticlesGrid from "./components/LatestArticlesGrid.vue";

const ctx = UseUiContext();
UseSeoMeta();

const homePage = computed(() =>
  ctx.kind === "content" && ctx.data && typeof ctx.data === "object" && "title" in ctx.data
    ? ctx.data
    : null
);
const articles = computed(() => ("items" in ctx && Array.isArray(ctx.items) ? ctx.items : []));
const pagination = computed(() => ("pagination" in ctx ? ctx.pagination : undefined));

const sliderArticles = computed(() => articles.value.slice(0, 5));
const topStories = computed(() =>
  articles.value.length > 5 ? articles.value.slice(5, 11) : articles.value.slice(0, 6)
);
const tickerArticles = computed(() => articles.value.slice(0, 6));
const showcaseLeft = computed(() => articles.value.slice(0, 6));
const showcaseFeatured = computed(() => articles.value[0] ?? null);
const showcaseRight = computed(() =>
  articles.value.length > 6 ? articles.value.slice(6, 12) : articles.value.slice(0, 6)
);
const popularReads = computed(() => articles.value.slice(0, 6));

const catLabels = computed(() => {
  const cats = ctx.categories ?? [];
  return {
    left: cats[0]?.name || "Editor's Picks",
    center: cats[1]?.name || "Spotlight",
    right: cats[2]?.name || "More Stories"
  };
});
</script>

<template>
  <section class="nd-home">
    <div v-if="articles.length" class="hero-grid">
      <div class="hero-main">
        <LatestArticlesSlider :articles="sliderArticles" />
      </div>
      <div class="hero-sidebar">
        <TopStoriesList title="Top Stories" :articles="topStories" />
      </div>
    </div>

    <article v-if="homePage && homePage.body" class="article my-8">
      <h1 class="header1">{{ homePage.title }}</h1>
      <NRichContent :html="homePage.body" class="content-body" />
    </article>

    <NewsletterBanner />

    <MostSearchedTicker label="Most Searched" :articles="tickerArticles" />

    <CategoryShowcase
      v-if="articles.length >= 2"
      :left-heading="catLabels.left"
      :center-heading="catLabels.center"
      :right-heading="catLabels.right"
      :left-articles="showcaseLeft"
      :featured="showcaseFeatured"
      :right-articles="showcaseRight"
    />

    <PopularReadsBand v-if="articles.length" title="Popular Reads" :articles="popularReads" />

    <LatestArticlesGrid title="Latest articles" :articles="articles" />

    <div v-if="pagination && pagination.totalPages > 1" class="pagination-wrap">
      <NPagination
        :page="pagination.page"
        :total-pages="pagination.totalPages"
        base-path="/"
      />
      <p class="pagination-info">
        Page {{ pagination.page }} of {{ pagination.totalPages }}
      </p>
    </div>
  </section>
</template>
