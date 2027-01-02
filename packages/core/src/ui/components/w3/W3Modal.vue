<script setup lang="ts">
import { onBeforeUnmount, onMounted } from "vue";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title?: string;
    size?: "sm" | "md" | "lg";
  }>(),
  {
    title: "",
    size: "md"
  }
);

const emit = defineEmits<{
  (e: "close"): void;
}>();

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape" && props.open) {
    emit("close");
  }
}

onMounted(() => {
  if (typeof window !== "undefined") {
    window.addEventListener("keydown", onKeydown);
  }
});

onBeforeUnmount(() => {
  if (typeof window !== "undefined") {
    window.removeEventListener("keydown", onKeydown);
  }
});
</script>

<template>
  <div
    v-if="open"
    class="w3-modal-backdrop"
    role="dialog"
    aria-modal="true"
    :aria-label="title || 'Dialog'"
    @click.self="emit('close')"
  >
    <div :class="['w3-modal-box', `w3-modal-${size}`]">
      <div class="w3-card-header" style="cursor: default;">
        <span class="w3-card-title">{{ title }}</span>
        <button type="button" class="w3-collapse-btn" aria-label="Close modal" @click="emit('close')">
          ✕
        </button>
      </div>
      <div class="w3-card-body">
        <slot />
      </div>
      <div v-if="$slots.footer" class="w3-card-footer">
        <slot name="footer" />
      </div>
    </div>
  </div>
</template>
