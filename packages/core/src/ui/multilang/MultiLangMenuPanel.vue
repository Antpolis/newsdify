<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import {
  fetchMultiLangSettings,
  type MultiLangLocaleConfig
} from "./api";

const props = defineProps<{
  menuId?: string;
  lang: string | null;
  slug: string;
  metadata?: Record<string, Record<string, unknown>>;
  readOnly?: boolean;
}>();

const emit = defineEmits<{
  (e: "update:lang", value: string | null): void;
  (e: "update:metadata", value: Record<string, Record<string, unknown>>): void;
}>();

const locales = ref<MultiLangLocaleConfig[]>([]);
const defaultLocale = ref("");
const loading = ref(false);

const selectedLang = computed(() => props.lang ?? "");

const slugSuffixHint = computed(() => {
  if (!props.lang || props.lang === defaultLocale.value) {
    return "";
  }
  const suffix = `-${props.lang.toLowerCase()}`;
  const currentSlug = props.slug.trim();
  const baseSlug = currentSlug
    ? currentSlug.endsWith(suffix)
      ? currentSlug.slice(0, -suffix.length)
      : currentSlug
    : "main";
  return `Tip: Use slug "${baseSlug}${suffix}" so themes requesting "${baseSlug}" automatically load this menu for ${props.lang}.`;
});

function onLanguageChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  emit("update:lang", value || null);
}

onMounted(async () => {
  loading.value = true;
  try {
    const settings = await fetchMultiLangSettings();
    locales.value = settings.locales ?? [];
    defaultLocale.value = settings.defaultLocale ?? "";
  } catch {
    locales.value = [];
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div class="multilang-menu-panel">
    <label for="menu-lang">Language</label>
    <select
      id="menu-lang"
      :value="selectedLang"
      :disabled="readOnly || loading"
      @change="onLanguageChange"
    >
      <option value="">All / Default</option>
      <option
        v-for="locale in locales"
        :key="locale.code"
        :value="locale.code"
      >
        {{ locale.label }} ({{ locale.code }})
      </option>
    </select>
    <p v-if="slugSuffixHint" class="multilang-menu-hint">
      {{ slugSuffixHint }}
    </p>
  </div>
</template>

<style scoped>
.multilang-menu-panel {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.multilang-menu-hint {
  margin: 0;
  font-size: 0.82rem;
  color: var(--text-muted, #64748b);
}
</style>
