<script setup lang="ts">
withDefaults(
  defineProps<{
    label?: string;
    forId?: string;
    hint?: string;
    error?: string;
    required?: boolean;
  }>(),
  {
    label: "",
    forId: undefined,
    hint: "",
    error: "",
    required: false
  }
);
</script>

<template>
  <div class="form-group">
    <label v-if="label" :for="forId">
      {{ label }}
      <span v-if="required" style="color: var(--danger);">*</span>
    </label>
    <slot />
    <p v-if="error" class="w3-field-error">{{ error }}</p>
    <p v-else-if="hint" class="muted" style="margin: 0.25rem 0 0;">{{ hint }}</p>
  </div>
</template>
