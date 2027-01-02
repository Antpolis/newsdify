<script setup lang="ts">
withDefaults(
  defineProps<{
    variant?: "primary" | "info" | "success" | "warning" | "danger" | "neutral";
    soft?: boolean;
  }>(),
  {
    variant: "neutral",
    soft: true
  }
);
</script>

<template>
  <span :class="['w3-badge', `w3-badge-${variant}`, { 'is-solid': !soft }]">
    <slot />
  </span>
</template>
