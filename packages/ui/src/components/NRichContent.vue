<script setup lang="ts">
defineOptions({ name: "NRichContent" });

defineProps<{
  html: string;
}>();
</script>

<template>
  <div class="n-rich-content" v-html="html" />
</template>
