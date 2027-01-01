<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import {
  createWorkflowDefinition,
  deleteWorkflowDefinition,
  fetchWorkflowDefinitions,
  fetchWorkflowTemplates,
  updateWorkflowDefinition,
  type WorkflowDefinitionItem,
  type WorkflowTemplateItem
} from "./api";

const router = useRouter();

const definitions = ref<WorkflowDefinitionItem[]>([]);
const templates = ref<WorkflowTemplateItem[]>([]);
const imapConfigured = ref(false);
const openaiConfigured = ref(false);
const loading = ref(true);
const errorMessage = ref("");
const successMessage = ref("");
const togglingId = ref<string | null>(null);
const deletingId = ref<string | null>(null);

const showTemplateModal = ref(false);
const selectedTemplateId = ref("");
const newName = ref("");
const newSlug = ref("");
const newDescription = ref("");
const creating = ref(false);
const createError = ref("");

async function loadData(): Promise<void> {
  loading.value = true;
  errorMessage.value = "";
  try {
    const [defsRes, tplRes] = await Promise.all([
      fetchWorkflowDefinitions(),
      fetchWorkflowTemplates()
    ]);
    definitions.value = defsRes.items;
    imapConfigured.value = defsRes.imapConfigured;
    openaiConfigured.value = defsRes.openaiConfigured;
    templates.value = tplRes.items;
    if (!selectedTemplateId.value && tplRes.items.length > 0) {
      selectedTemplateId.value =
        tplRes.items.find((t) => t.isDefault)?.id ?? tplRes.items[0].id;
    }
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : "Failed to load workflow definitions.";
  } finally {
    loading.value = false;
  }
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function openTemplateModal(): void {
  createError.value = "";
  const tpl =
    templates.value.find((t) => t.id === selectedTemplateId.value) ??
    templates.value[0];
  if (tpl) {
    selectedTemplateId.value = tpl.id;
    newName.value = tpl.name.replace(/\s*\(Default\)$/, "");
    newSlug.value = `${tpl.slug}-${Date.now().toString().slice(-4)}`;
    newDescription.value = tpl.description;
  }
  showTemplateModal.value = true;
}

function onSelectTemplate(templateId: string): void {
  selectedTemplateId.value = templateId;
  const tpl = templates.value.find((t) => t.id === templateId);
  if (tpl) {
    newName.value = tpl.name.replace(/\s*\(Default\)$/, "");
    newSlug.value = `${tpl.slug}-${Date.now().toString().slice(-4)}`;
    newDescription.value = tpl.description;
  }
}

async function handleCreateFromTemplate(): Promise<void> {
  createError.value = "";
  const name = newName.value.trim();
  const slug = slugify(newSlug.value || name);
  if (!name) {
    createError.value = "Workflow name is required.";
    return;
  }
  if (!slug) {
    createError.value = "Workflow slug is required.";
    return;
  }

  creating.value = true;
  try {
    const created = await createWorkflowDefinition({
      slug,
      name,
      description: newDescription.value.trim(),
      templateId: selectedTemplateId.value,
      enabled: false
    });
    showTemplateModal.value = false;
    router.push(`/workflow/definitions/${created.id}`);
  } catch (err) {
    createError.value =
      err instanceof Error ? err.message : "Failed to create workflow definition.";
  } finally {
    creating.value = false;
  }
}

async function handleToggleEnabled(def: WorkflowDefinitionItem): Promise<void> {
  togglingId.value = def.id;
  errorMessage.value = "";
  successMessage.value = "";
  try {
    const updated = await updateWorkflowDefinition(def.id, {
      enabled: !def.enabled
    });
    const idx = definitions.value.findIndex((item) => item.id === def.id);
    if (idx !== -1) {
      definitions.value[idx] = updated;
    }
    successMessage.value = `"${updated.name}" is now ${updated.enabled ? "enabled" : "disabled"}.`;
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : "Failed to update workflow status.";
  } finally {
    togglingId.value = null;
  }
}

async function handleDelete(def: WorkflowDefinitionItem): Promise<void> {
  deletingId.value = def.id;
  errorMessage.value = "";
  successMessage.value = "";
  try {
    await deleteWorkflowDefinition(def.id);
    definitions.value = definitions.value.filter((item) => item.id !== def.id);
    successMessage.value = `Deleted workflow "${def.name}".`;
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : "Failed to delete workflow definition.";
  } finally {
    deletingId.value = null;
  }
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

onMounted(() => {
  void loadData();
});
</script>

<template>
  <section class="mx-auto max-w-6xl space-y-6 p-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold">Workflow Builder</h1>
        <p class="mt-1 text-sm opacity-70">
          Design visual editorial intake and AI research pipelines using reusable DAG workflows.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="badge"
          :class="imapConfigured ? 'badge-success' : 'badge-warning'"
          title="Configure NEWSDIFY_SECRET_IMAP_HOST, NEWSDIFY_SECRET_IMAP_USER, and NEWSDIFY_SECRET_IMAP_PASS"
        >
          IMAP: {{ imapConfigured ? "Configured" : "Not configured" }}
        </span>
        <span
          class="badge"
          :class="openaiConfigured ? 'badge-success' : 'badge-warning'"
          title="Configure NEWSDIFY_SECRET_OPENAI_API_KEY"
        >
          OpenAI: {{ openaiConfigured ? "Configured" : "Not configured" }}
        </span>
        <button class="btn btn-primary btn-sm" @click="openTemplateModal">
          New from Template
        </button>
      </div>
    </div>

    <div v-if="errorMessage" class="alert alert-error text-sm">
      <span>{{ errorMessage }}</span>
    </div>
    <div v-if="successMessage" class="alert alert-success text-sm">
      <span>{{ successMessage }}</span>
    </div>

    <div v-if="!imapConfigured || !openaiConfigured" class="alert alert-info text-xs">
      <span>
        Credentials are managed via environment secrets only (never stored in the UI).
        Set <code>NEWSDIFY_SECRET_IMAP_HOST</code>, <code>NEWSDIFY_SECRET_IMAP_USER</code>,
        <code>NEWSDIFY_SECRET_IMAP_PASS</code> for email intake and
        <code>NEWSDIFY_SECRET_OPENAI_API_KEY</code> for AI nodes.
      </span>
    </div>

    <div v-if="loading" class="py-12 text-center opacity-60">
      Loading workflow definitions...
    </div>

    <div
      v-else-if="definitions.length === 0"
      class="card border border-base-300 bg-base-100 p-10 text-center"
    >
      <p class="text-base font-medium">No workflows yet</p>
      <p class="mt-1 text-sm opacity-70">
        Clone one of the 3 built-in templates to start building your editorial pipeline.
      </p>
      <div class="mt-4">
        <button class="btn btn-primary btn-sm" @click="openTemplateModal">
          New from Template
        </button>
      </div>
    </div>

    <div v-else class="overflow-x-auto rounded-box border border-base-300 bg-base-100">
      <table class="table table-sm">
        <thead>
          <tr>
            <th>Name</th>
            <th>Slug</th>
            <th>Nodes</th>
            <th>Version</th>
            <th>Enabled</th>
            <th>Updated</th>
            <th class="text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="def in definitions" :key="def.id">
            <td>
              <div class="font-medium">{{ def.name }}</div>
              <div v-if="def.description" class="text-xs opacity-60">
                {{ def.description }}
              </div>
            </td>
            <td class="font-mono text-xs">{{ def.slug }}</td>
            <td>{{ def.graph?.nodes?.length ?? 0 }}</td>
            <td>v{{ def.version }}</td>
            <td>
              <input
                type="checkbox"
                class="toggle toggle-primary toggle-sm"
                :checked="def.enabled"
                :disabled="togglingId === def.id"
                @change="handleToggleEnabled(def)"
              />
            </td>
            <td class="text-xs opacity-70">{{ formatDate(def.updatedAt) }}</td>
            <td class="space-x-2 text-right">
              <router-link
                :to="`/workflow/definitions/${def.id}`"
                class="btn btn-outline btn-xs"
              >
                Edit
              </router-link>
              <button
                class="btn btn-ghost btn-xs text-error"
                :disabled="deletingId === def.id"
                @click="handleDelete(def)"
              >
                Delete
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- New from Template Modal -->
    <div v-if="showTemplateModal" class="modal modal-open">
      <div class="modal-box max-w-2xl space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-semibold">New Workflow from Template</h2>
          <button class="btn btn-ghost btn-sm btn-circle" @click="showTemplateModal = false">
            ✕
          </button>
        </div>

        <div v-if="createError" class="alert alert-error text-sm">
          <span>{{ createError }}</span>
        </div>

        <div class="grid gap-3">
          <button
            v-for="tpl in templates"
            :key="tpl.id"
            type="button"
            class="rounded-box border p-3 text-left transition"
            :class="
              selectedTemplateId === tpl.id
                ? 'border-primary bg-primary/5'
                : 'border-base-300 hover:border-base-content/30'
            "
            @click="onSelectTemplate(tpl.id)"
          >
            <div class="flex items-center justify-between">
              <span class="font-medium">{{ tpl.name }}</span>
              <span v-if="tpl.isDefault" class="badge badge-primary badge-xs">Default</span>
            </div>
            <p class="mt-1 text-xs opacity-70">{{ tpl.description }}</p>
            <div class="mt-2 text-xs opacity-50">
              {{ tpl.graph.nodes.length }} nodes · {{ tpl.graph.edges.length }} edges
            </div>
          </button>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <label class="form-control">
            <span class="label-text text-xs font-medium">Name</span>
            <input v-model="newName" type="text" class="input input-bordered input-sm" />
          </label>
          <label class="form-control">
            <span class="label-text text-xs font-medium">Slug</span>
            <input v-model="newSlug" type="text" class="input input-bordered input-sm font-mono" />
          </label>
        </div>

        <label class="form-control">
          <span class="label-text text-xs font-medium">Description</span>
          <textarea
            v-model="newDescription"
            rows="2"
            class="textarea textarea-bordered textarea-sm"
          />
        </label>

        <div class="modal-action">
          <button class="btn btn-ghost btn-sm" @click="showTemplateModal = false">
            Cancel
          </button>
          <button
            class="btn btn-primary btn-sm"
            :disabled="creating"
            @click="handleCreateFromTemplate"
          >
            {{ creating ? "Creating..." : "Create & Open Editor" }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
