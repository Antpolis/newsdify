<script setup lang="ts">
withDefaults(
  defineProps<{
    label: string;
    value: string | number;
    variant?: "primary" | "success" | "warning" | "danger" | "info";
    to?: string;
  }>(),
  {
    variant: "primary",
    to: undefined
  }
);
</script>

<template>
  <component :is="to ? 'router-link' : 'div'" :to="to" class="w3-stat-card">
    <div class="w3-stat-top">
      <span class="w3-stat-label">{{ label }}</span>
      <slot name="icon" />
    </div>
    <div :class="['w3-stat-value', `w3-text-${variant}`]">{{ value }}</div>
    <slot name="footer" />
  </component>
</template>
