<script setup lang="ts">
withDefaults(
  defineProps<{
    variant?: "primary" | "info" | "warning" | "danger" | "neutral";
    size?: "sm" | "md" | "lg";
    square?: boolean;
    type?: "button" | "submit" | "reset";
    disabled?: boolean;
    loading?: boolean;
  }>(),
  {
    variant: "neutral",
    size: "md",
    square: false,
    type: "button",
    disabled: false,
    loading: false
  }
);
</script>

<template>
  <button
    :type="type"
    :disabled="disabled || loading"
    :class="[
      square ? 'w3-action-btn' : 'btn',
      !square && size === 'sm' ? 'btn-sm' : '',
      !square && size === 'lg' ? 'w3-btn-lg' : '',
      variant === 'primary' ? 'btn-primary' : '',
      variant === 'info' ? 'w3-btn-info' : '',
      variant === 'warning' ? (square ? 'w3-action-edit' : 'w3-btn-warning') : '',
      variant === 'danger' ? (square ? 'w3-action-delete' : 'btn-danger') : ''
    ]"
  >
    <slot />
  </button>
</template>
