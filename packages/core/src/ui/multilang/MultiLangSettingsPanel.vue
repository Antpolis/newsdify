<script setup lang="ts">
import { onMounted, ref } from "vue";
import {
  fetchMultiLangSettings,
  updateMultiLangSettings,
  type MultiLangLocaleConfig,
  type MultiLangLocaleDir,
  type MultiLangSettings
} from "./api";

defineProps<{
  readOnly?: boolean;
}>();

const loading = ref(true);
const saving = ref(false);
const error = ref("");
const success = ref("");

const defaultLocale = ref("en-US");
const prefixDefaultLocale = ref(false);
const locales = ref<MultiLangLocaleConfig[]>([]);

const newCode = ref("");
const newLabel = ref("");
const newDir = ref<MultiLangLocaleDir>("ltr");

function applySettings(settings: MultiLangSettings) {
  defaultLocale.value = settings.defaultLocale;
  prefixDefaultLocale.value = settings.prefixDefaultLocale;
  locales.value = settings.locales.map((l) => ({
    code: l.code,
    label: l.label,
    dir: l.dir ?? "ltr"
  }));
}

async function load() {
  loading.value = true;
  error.value = "";
  try {
    const settings = await fetchMultiLangSettings();
    applySettings(settings);
  } catch (err) {
    error.value = err instanceof Error ? err.message : "Failed to load Multi-Lang settings.";
  } finally {
    loading.value = false;
  }
}

function addLocale() {
  error.value = "";
  success.value = "";
  const code = newCode.value.trim();
  const label = newLabel.value.trim();
  if (!code || !label) {
    error.value = "Both locale code (e.g. th-TH) and label are required.";
    return;
  }
  if (locales.value.some((l) => l.code.toLowerCase() === code.toLowerCase())) {
    error.value = `Locale "${code}" is already configured.`;
    return;
  }
  locales.value.push({ code, label, dir: newDir.value });
  newCode.value = "";
  newLabel.value = "";
  newDir.value = "ltr";
}

function removeLocale(code: string) {
  error.value = "";
  success.value = "";
  if (locales.value.length <= 1) {
    error.value = "At least one locale must remain enabled.";
    return;
  }
  locales.value = locales.value.filter((l) => l.code !== code);
  if (defaultLocale.value === code) {
    defaultLocale.value = locales.value[0]?.code ?? "";
  }
}

async function save() {
  saving.value = true;
  error.value = "";
  success.value = "";
  try {
    const payload: MultiLangSettings = {
      defaultLocale: defaultLocale.value,
      prefixDefaultLocale: prefixDefaultLocale.value,
      locales: locales.value.map((l) => ({
        code: l.code.trim(),
        label: l.label.trim(),
        dir: l.dir ?? "ltr"
      }))
    };
    const updated = await updateMultiLangSettings(payload);
    applySettings(updated);
    success.value = "Multi-Lang settings saved.";
  } catch (err) {
    error.value = err instanceof Error ? err.message : "Failed to save Multi-Lang settings.";
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="multilang-settings-panel">
    <div v-if="loading" class="panel-status">Loading Multi-Lang settings…</div>

    <template v-else>
      <div v-if="error" class="panel-alert panel-error" role="alert">{{ error }}</div>
      <div v-if="success" class="panel-alert panel-success" role="status">{{ success }}</div>

      <form class="multilang-form" @submit.prevent="save">
        <div class="form-row">
          <label for="ml-default-locale">Default locale</label>
          <select
            id="ml-default-locale"
            v-model="defaultLocale"
            :disabled="readOnly || locales.length === 0"
          >
            <option v-for="loc in locales" :key="loc.code" :value="loc.code">
              {{ loc.label }} ({{ loc.code }})
            </option>
          </select>
        </div>

        <div class="form-row form-checkbox">
          <label>
            <input
              v-model="prefixDefaultLocale"
              type="checkbox"
              :disabled="readOnly"
            />
            Prefix URLs for the default locale (e.g. <code>/en-US/...</code>)
          </label>
        </div>

        <fieldset class="locales-fieldset">
          <legend>Enabled locales</legend>

          <div class="table-wrap">
            <table class="locales-table">
            <thead>
              <tr>
                <th>Code (BCP-47)</th>
                <th>Label</th>
                <th>Direction</th>
                <th v-if="!readOnly">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="loc in locales" :key="loc.code">
                <td><code>{{ loc.code }}</code></td>
                <td>
                  <input
                    v-if="!readOnly"
                    v-model="loc.label"
                    type="text"
                    required
                  />
                  <span v-else>{{ loc.label }}</span>
                </td>
                <td>
                  <select v-if="!readOnly" v-model="loc.dir">
                    <option value="ltr">LTR</option>
                    <option value="rtl">RTL</option>
                  </select>
                  <span v-else>{{ (loc.dir ?? "ltr").toUpperCase() }}</span>
                </td>
                <td v-if="!readOnly">
                  <button
                    type="button"
                    class="btn-link btn-danger"
                    :disabled="locales.length <= 1"
                    @click="removeLocale(loc.code)"
                  >
                    Remove
                  </button>
                </td>
              </tr>
            </tbody>
            </table>
          </div>

          <div v-if="!readOnly" class="add-locale-row">
            <input
              v-model="newCode"
              type="text"
              placeholder="Code (e.g. th-TH)"
            />
            <input
              v-model="newLabel"
              type="text"
              placeholder="Label (e.g. ไทย)"
            />
            <select v-model="newDir">
              <option value="ltr">LTR</option>
              <option value="rtl">RTL</option>
            </select>
            <button type="button" class="btn w3-btn-info" @click="addLocale">
              Add locale
            </button>
          </div>
        </fieldset>

        <div v-if="!readOnly" class="form-actions">
          <button type="submit" class="btn btn-primary" :disabled="saving">
            {{ saving ? "Saving…" : "Save settings" }}
          </button>
        </div>
      </form>
    </template>
  </section>
</template>

<style scoped>
.multilang-settings-panel {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.panel-alert {
  padding: 0.625rem 0.875rem;
  border-radius: 6px;
  font-size: 0.875rem;
}

.panel-error {
  background: #fef2f2;
  color: #991b1b;
  border: 1px solid #fecaca;
}

.panel-success {
  background: #f0fdf4;
  color: #166534;
  border: 1px solid #bbf7d0;
}

.multilang-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-row {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.form-checkbox label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 400;
}

.locales-fieldset {
  border: 1px solid var(--border-color, #e5e7eb);
  border-radius: 6px;
  padding: 0.875rem;
}

.locales-table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 0.75rem;
}

.locales-table th,
.locales-table td {
  text-align: left;
  padding: 0.45rem 0.5rem;
  border-bottom: 1px solid var(--border-color, #e5e7eb);
}

.add-locale-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
}

.btn-link {
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  text-decoration: underline;
}

.btn-danger {
  color: #b91c1c;
}
</style>
