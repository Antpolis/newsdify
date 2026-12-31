<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { GetCoverMedia, GetPrimaryTerm, type ContentDto } from "@newsdify/sdk/ui";

const props = defineProps<{
  articles: ContentDto[];
}>();

const activeIndex = ref(0);
const isPaused = ref(false);
let timer: ReturnType<typeof setInterval> | null = null;

function next() {
  if (props.articles.length <= 1) return;
  activeIndex.value = (activeIndex.value + 1) % props.articles.length;
}

function prev() {
  if (props.articles.length <= 1) return;
  activeIndex.value = (activeIndex.value - 1 + props.articles.length) % props.articles.length;
}

function goTo(index: number) {
  activeIndex.value = index;
}

function stopTimer() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

function startTimer() {
  stopTimer();
  if (props.articles.length <= 1) return;
  timer = setInterval(() => {
    if (!isPaused.value) next();
  }, 6000);
}

watch(() => props.articles.length, () => {
  if (activeIndex.value >= props.articles.length) activeIndex.value = 0;
  startTimer();
});

onMounted(startTimer);
onBeforeUnmount(stopTimer);
</script>

<template>
  <div
    v-if="articles.length"
    class="latest-slider"
    role="region"
    aria-label="Latest articles slider"
    @mouseenter="isPaused = true"
    @mouseleave="isPaused = false"
  >
    <div class="slider-track">
      <NLink
        v-for="(article, idx) in articles"
        :key="article.id || article.slug"
        :to="`/article/${article.slug}`"
        class="slider-slide"
        :class="{ 'is-active': idx === activeIndex }"
        :aria-hidden="idx !== activeIndex"
      >
        <NImage
          v-if="GetCoverMedia(article)"
          :media="GetCoverMedia(article)"
          :alt="GetCoverMedia(article)?.alt || article.title"
          class="slider-media"
        />
        <div v-else class="slider-media-placeholder" aria-hidden="true" />
        <div class="slider-scrim" aria-hidden="true" />
        <div class="slider-content">
          <span v-if="GetPrimaryTerm(article, 'category')" class="slider-badge">
            {{ GetPrimaryTerm(article, "category")?.name }}
          </span>
          <h2 class="slider-title">{{ article.title }}</h2>
          <div class="slider-meta">
            <NDate v-if="article.publishedAt" :date="article.publishedAt" format="long" />
          </div>
        </div>
      </NLink>
    </div>

    <template v-if="articles.length > 1">
      <button
        type="button"
        class="slider-arrow is-prev"
        aria-label="Previous slide"
        @click.prevent="prev"
      >
        &#8249;
      </button>
      <button
        type="button"
        class="slider-arrow is-next"
        aria-label="Next slide"
        @click.prevent="next"
      >
        &#8250;
      </button>
      <div class="slider-dots" role="tablist" aria-label="Slide navigation">
        <button
          v-for="(article, idx) in articles"
          :key="article.id || idx"
          type="button"
          class="slider-dot"
          :class="{ 'is-active': idx === activeIndex }"
          :aria-label="`Go to slide ${idx + 1}`"
          :aria-selected="idx === activeIndex"
          role="tab"
          @click.prevent="goTo(idx)"
        />
      </div>
    </template>
  </div>
</template>
