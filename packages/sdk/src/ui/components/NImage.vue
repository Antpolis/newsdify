<script setup lang="ts">
import { computed } from "vue";
import type { MediaDto } from "../types";

defineOptions({ name: "NImage" });

const props = withDefaults(
  defineProps<{
    src?: string;
    media?: MediaDto | null;
    alt?: string;
    width?: number;
    height?: number;
    loading?: "lazy" | "eager";
  }>(),
  {
    src: undefined,
    media: null,
    alt: undefined,
    width: undefined,
    height: undefined,
    loading: "lazy"
  }
);

const resolvedSrc = computed(() => props.media?.url || props.src || "");
const resolvedAlt = computed(() => props.alt ?? props.media?.alt ?? "");
const resolvedWidth = computed(() => props.width ?? props.media?.width ?? undefined);
const resolvedHeight = computed(() => props.height ?? props.media?.height ?? undefined);
</script>

<template>
  <img
    v-if="resolvedSrc"
    :src="resolvedSrc"
    :alt="resolvedAlt"
    :width="resolvedWidth"
    :height="resolvedHeight"
    :loading="props.loading"
    class="n-image"
  />
</template>
