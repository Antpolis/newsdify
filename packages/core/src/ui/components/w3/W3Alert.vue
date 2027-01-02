<script setup lang="ts">
import { ref } from "vue";

withDefaults(
  defineProps<{
    variant?: "info" | "success" | "warning" | "danger";
    dismissible?: boolean;
  }>(),
  {
    variant: "info",
    dismissible: false
  }
);

const dismissed = ref(false);
</script>

<template>
  <div
    v-if="!dismissed"
    :class="[
      'alert',
      'w3-alert',
      variant === 'danger'
        ? 'alert-error'
        : variant === 'success'
          ? 'alert-success'
          : variant === 'warning'
            ? 'alert-warn'
            : 'w3-alert-info'
    ]"
    role="alert"
  >
    <div class="w3-alert-content">
      <slot />
    </div>
    <button
      v-if="dismissible"
      type="button"
      class="w3-alert-close"
      aria-label="Dismiss alert"
      @click="dismissed = true"
    >
      ✕
    </button>
  </div>
</template>
