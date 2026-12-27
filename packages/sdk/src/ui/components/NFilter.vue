<script lang="ts">
import type { InjectionKey } from "vue";

export type FilterRunner = (name: string, value: unknown) => unknown;

export const NEWSDIFY_FILTER_RUNNER: InjectionKey<FilterRunner> = Symbol("NEWSDIFY_FILTER_RUNNER");
</script>

<script setup lang="ts">
import { computed, inject } from "vue";

defineOptions({ name: "NFilter" });

const props = defineProps<{
  name: string;
  value?: unknown;
}>();

const runFilter = inject(NEWSDIFY_FILTER_RUNNER, null);

const filteredValue = computed(() =>
  runFilter ? runFilter(props.name, props.value) : props.value
);
</script>

<template>
  <slot :value="filteredValue">{{ filteredValue }}</slot>
</template>
