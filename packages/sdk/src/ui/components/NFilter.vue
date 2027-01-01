<script lang="ts">
export { N_FILTER_RUNNER, NEWSDIFY_FILTER_RUNNER, type FilterRunner } from "../types";
</script>

<script setup lang="ts">
import { computed, inject } from "vue";
import { N_FILTER_RUNNER } from "../types";

defineOptions({ name: "NFilter" });

const props = defineProps<{
  name: string;
  value?: unknown;
}>();

const runFilter = inject(N_FILTER_RUNNER, null);

const filteredValue = computed(() =>
  runFilter ? runFilter(props.name, props.value) : props.value
);
</script>

<template>
  <slot :value="filteredValue">{{ filteredValue }}</slot>
</template>
