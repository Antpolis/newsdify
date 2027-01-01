<script setup lang="ts">
import MultiLangTranslationPanel from "./MultiLangTranslationPanel.vue";

defineProps<{
  termId?: string;
  readOnly?: boolean;
}>();
</script>

<template>
  <MultiLangTranslationPanel
    entity-kind="term"
    :entity-id="termId"
    :read-only="readOnly"
  />
</template>
