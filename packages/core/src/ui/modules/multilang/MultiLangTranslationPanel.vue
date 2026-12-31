<script setup lang="ts">
import { ref, watch } from "vue";
import {
  fetchEntityTranslations,
  linkEntityTranslation,
  unlinkEntityTranslation,
  type TranslationEntityType,
  type TranslationGroupResponse
} from "./api";

const props = defineProps<{
  entityKind: TranslationEntityType;
  entityId?: string;
  readOnly?: boolean;
}>();

const loading = ref(false);
const busy = ref(false);
const error = ref("");
const group = ref<TranslationGroupResponse | null>(null);
const targetIdInput = ref("");

async function load() {
  if (!props.entityId) {
    group.value = null;
    error.value = "";
    return;
  }
  loading.value = true;
  error.value = "";
  try {
    group.value = await fetchEntityTranslations(props.entityKind, props.entityId);
  } catch (err) {
    error.value = err instanceof Error ? err.message : "Failed to load translations.";
    group.value = null;
  } finally {
    loading.value = false;
  }
}

async function handleLink() {
  if (!props.entityId) return;
  const targetId = targetIdInput.value.trim();
  if (!targetId) {
    error.value = "Enter a target entity ID to link.";
    return;
  }
  busy.value = true;
  error.value = "";
  try {
    group.value = await linkEntityTranslation(props.entityKind, props.entityId, targetId);
    targetIdInput.value = "";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "Failed to link translation.";
  } finally {
    busy.value = false;
  }
}

async function handleUnlink() {
  if (!props.entityId) return;
  busy.value = true;
  error.value = "";
  try {
    await unlinkEntityTranslation(props.entityKind, props.entityId);
    await load();
  } catch (err) {
    error.value = err instanceof Error ? err.message : "Failed to unlink translation.";
  } finally {
    busy.value = false;
  }
}

watch(
  () => [props.entityKind, props.entityId] as const,
  () => {
    void load();
  },
  { immediate: true }
);
</script>

<template>
  <section class="multilang-translation-panel">
    <p v-if="!entityId" class="panel-muted">
      Save this {{ entityKind }} first to manage translations.
    </p>

    <div v-else-if="loading" class="panel-muted">Loading translations…</div>

    <template v-else>
      <div v-if="error" class="panel-error" role="alert">{{ error }}</div>

      <template v-if="group">
        <div class="current-locale">
          <span>Locale:</span>
          <strong class="locale-badge">{{ group.locale }}</strong>
        </div>

        <div class="translations-section">
          <h4>Linked translations</h4>
          <ul v-if="group.translations.length" class="translations-list">
            <li v-for="item in group.translations" :key="item.id">
              <span class="locale-badge">{{ item.locale }}</span>
              <span class="translation-title">
                {{ item.title || item.name || item.slug }}
              </span>
              <code class="translation-id">{{ item.id }}</code>
            </li>
          </ul>
          <p v-else class="panel-muted">No linked translations yet.</p>
        </div>

        <div v-if="group.missingLocales.length" class="missing-locales">
          <span>Missing locales:</span>
          <span
            v-for="code in group.missingLocales"
            :key="code"
            class="locale-badge locale-missing"
          >
            {{ code }}
          </span>
        </div>

        <div v-if="!readOnly" class="translation-actions">
          <form class="link-form" @submit.prevent="handleLink">
            <input
              v-model="targetIdInput"
              type="text"
              :placeholder="`Target ${entityKind} UUID`"
              :disabled="busy"
            />
            <button type="submit" class="btn-secondary" :disabled="busy">
              Link translation
            </button>
          </form>

          <button
            v-if="group.translationGroupId"
            type="button"
            class="btn-link btn-danger"
            :disabled="busy"
            @click="handleUnlink"
          >
            Unlink from group
          </button>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.multilang-translation-panel {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.panel-muted {
  color: var(--text-muted, #6b7280);
  font-size: 0.875rem;
  margin: 0;
}

.panel-error {
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  font-size: 0.875rem;
  background: #fef2f2;
  color: #991b1b;
  border: 1px solid #fecaca;
}

.current-locale,
.missing-locales {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.875rem;
}

.locale-badge {
  display: inline-block;
  padding: 0.125rem 0.45rem;
  border-radius: 9999px;
  background: #e0f2fe;
  color: #075985;
  font-size: 0.75rem;
  font-weight: 600;
}

.locale-missing {
  background: #f3f4f6;
  color: #4b5563;
}

.translations-list {
  list-style: none;
  padding: 0;
  margin: 0.35rem 0 0;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.translations-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.875rem;
}

.translation-id {
  font-size: 0.75rem;
  color: var(--text-muted, #6b7280);
}

.translation-actions {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.link-form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.btn-link {
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  text-decoration: underline;
  align-self: flex-start;
}

.btn-danger {
  color: #b91c1c;
}
</style>
