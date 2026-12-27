<script setup lang="ts">
import { computed } from "vue";
import { SanitizeUrl } from "../utils";

defineOptions({ name: "NLink" });

const props = withDefaults(
  defineProps<{
    to: string;
    external?: boolean;
  }>(),
  {
    external: false
  }
);

const safeHref = computed(() => SanitizeUrl(props.to));
const isExternal = computed(
  () => props.external || /^https?:\/\//i.test(safeHref.value)
);
</script>

<template>
  <a
    :href="safeHref"
    :target="isExternal ? '_blank' : undefined"
    :rel="isExternal ? 'noopener noreferrer' : undefined"
    class="n-link"
  >
    <slot />
  </a>
</template>
