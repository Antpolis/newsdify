<script setup lang="ts">
import SeoEntityPanel from "./SeoEntityPanel.vue";

defineProps<{
  contentId?: string;
  type?: string;
  title?: string;
  slug?: string;
  readOnly?: boolean;
}>();
</script>

<template>
  <SeoEntityPanel
    entity-kind="content"
    :entity-id="contentId"
    :fallback-title="title"
    :fallback-slug="slug"
    :read-only="readOnly"
  />
</template>
