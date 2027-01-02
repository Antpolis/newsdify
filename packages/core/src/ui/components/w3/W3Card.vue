<script setup lang="ts">
import { ref } from "vue";

const props = withDefaults(
  defineProps<{
    title?: string;
    collapsible?: boolean;
    defaultOpen?: boolean;
  }>(),
  {
    title: "",
    collapsible: false,
    defaultOpen: true
  }
);

const isOpen = ref(props.defaultOpen);

function toggle() {
  if (props.collapsible) {
    isOpen.value = !isOpen.value;
  }
}
</script>

<template>
  <section class="card w3-section-card">
    <div
      v-if="title || $slots.header || $slots.actions"
      class="w3-card-header"
      :style="{ cursor: collapsible ? 'pointer' : 'default' }"
      @click="toggle"
    >
      <div class="w3-card-title">
        <slot name="icon" />
        <slot name="header">{{ title }}</slot>
      </div>
      <div class="actions" @click.stop>
        <slot name="actions" />
        <button
          v-if="collapsible"
          type="button"
          class="w3-collapse-btn"
          :aria-expanded="isOpen"
          aria-label="Toggle section"
          @click="toggle"
        >
          {{ isOpen ? "▴" : "▾" }}
        </button>
      </div>
    </div>

    <div v-show="!collapsible || isOpen" class="w3-card-body">
      <slot />
    </div>

    <div v-if="$slots.footer && (!collapsible || isOpen)" class="w3-card-footer">
      <slot name="footer" />
    </div>
  </section>
</template>
