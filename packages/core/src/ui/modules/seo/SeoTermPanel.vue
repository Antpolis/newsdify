<script setup lang="ts">
import SeoEntityPanel from "./SeoEntityPanel.vue";

defineProps<{
  termId?: string;
  taxonomy?: string;
  name?: string;
  slug?: string;
  readOnly?: boolean;
}>();
</script>

<template>
  <SeoEntityPanel
    entity-kind="term"
    :entity-id="termId"
    :fallback-title="name"
    :fallback-slug="slug"
    :read-only="readOnly"
  />
</template>
