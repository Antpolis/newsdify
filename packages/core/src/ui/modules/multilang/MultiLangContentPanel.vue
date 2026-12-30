<script setup lang="ts">
import MultiLangTranslationPanel from "./MultiLangTranslationPanel.vue";

defineProps<{
  contentId?: string;
  readOnly?: boolean;
}>();
</script>

<template>
  <MultiLangTranslationPanel
    entity-kind="content"
    :entity-id="contentId"
    :read-only="readOnly"
  />
</template>
