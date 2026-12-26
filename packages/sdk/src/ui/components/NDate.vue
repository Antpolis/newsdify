<script setup lang="ts">
import { computed } from "vue";

defineOptions({ name: "NDate" });

const props = withDefaults(
  defineProps<{
    date: string | Date;
    format?: "short" | "long";
  }>(),
  {
    format: "short"
  }
);

const parsedDate = computed(() => {
  const d = props.date instanceof Date ? props.date : new Date(props.date);
  return Number.isNaN(d.getTime()) ? null : d;
});

const isoString = computed(() =>
  parsedDate.value ? parsedDate.value.toISOString() : String(props.date)
);

const formattedDate = computed(() => {
  if (!parsedDate.value) {
    return String(props.date);
  }
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: props.format === "long" ? "long" : "short",
    day: "numeric",
    timeZone: "UTC"
  }).format(parsedDate.value);
});
</script>

<template>
  <time :datetime="isoString" class="n-date">{{ formattedDate }}</time>
</template>
