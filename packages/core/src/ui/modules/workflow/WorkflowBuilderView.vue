<script setup lang="ts">
import { Background } from "@vue-flow/background";
import { Controls } from "@vue-flow/controls";
import {
  Handle,
  Position,
  VueFlow,
  type Connection,
  type Edge,
  type EdgeMouseEvent,
  type Node,
  type NodeDragEvent,
  type NodeMouseEvent
} from "@vue-flow/core";
import "@vue-flow/core/dist/style.css";
import "@vue-flow/core/dist/theme-default.css";
import "@vue-flow/controls/dist/style.css";
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import {
  DECISION_OPERATORS,
  WORKFLOW_ROLES,
  fetchWorkflowDefinition,
  fetchWorkflowDefinitions,
  runWorkflowDefinition,
  updateWorkflowDefinition,
  type AiNodeConfig,
  type CreateArticleNodeConfig,
  type DecisionNodeConfig,
  type DecisionOperator,
  type InputNodeConfig,
  type TriageNodeConfig,
  type WorkflowDefinitionItem,
  type WorkflowEdge,
  type WorkflowGraph,
  type WorkflowNode,
  type WorkflowNodeType
} from "./api";

const route = useRoute();
const definitionId = computed(() => String(route.params.id ?? ""));

const definition = ref<WorkflowDefinitionItem | null>(null);
const name = ref("");
const description = ref("");
const enabled = ref(false);
const entryNodeId = ref("");
const imapConfigured = ref(false);
const openaiConfigured = ref(false);

const nodes = ref<Node[]>([]);
const edges = ref<Edge[]>([]);
const selectedNodeId = ref<string | null>(null);
const selectedEdgeId = ref<string | null>(null);

const loading = ref(true);
const saving = ref(false);
const errorMessage = ref("");
const validationError = ref("");
const successMessage = ref("");

// Test Run Modal
const showRunModal = ref(false);
const runFrom = ref("editor@example.com");
const runSubject = ref("Test workflow lead");
const runBodyText = ref("This is a sample lead to test the workflow pipeline.");
const runUrls = ref("");
const runInstructions = ref("");
const running = ref(false);
const runResult = ref("");
const runError = ref("");

const NODE_TYPE_META: Record<
  WorkflowNodeType,
  { title: string; badgeClass: string; borderClass: string }
> = {
  input: {
    title: "Input",
    badgeClass: "badge-info",
    borderClass: "border-info"
  },
  ai: {
    title: "AI",
    badgeClass: "badge-secondary",
    borderClass: "border-secondary"
  },
  triage: {
    title: "Triage",
    badgeClass: "badge-warning",
    borderClass: "border-warning"
  },
  decision: {
    title: "Decision",
    badgeClass: "badge-accent",
    borderClass: "border-accent"
  },
  create_article: {
    title: "Create Article",
    badgeClass: "badge-success",
    borderClass: "border-success"
  }
};

function toFlowNodes(wfNodes: WorkflowNode[]): Node[] {
  return wfNodes.map((n) => ({
    id: n.id,
    type: n.type,
    position: {
      x: Number.isFinite(n.position?.x) ? n.position.x : 100,
      y: Number.isFinite(n.position?.y) ? n.position.y : 160
    },
    data: {
      label: n.label ?? NODE_TYPE_META[n.type]?.title ?? n.type,
      nodeType: n.type,
      config: structuredClone(n.config ?? {})
    }
  }));
}

function toFlowEdges(wfEdges: WorkflowEdge[]): Edge[] {
  return wfEdges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    label: e.label ?? (e.isDefault ? "Default" : e.branchKey ?? ""),
    data: {
      branchKey: e.branchKey ?? "",
      isDefault: Boolean(e.isDefault)
    }
  }));
}

function buildWorkflowGraph(): WorkflowGraph {
  const wfNodes: WorkflowNode[] = nodes.value.map((n) => ({
    id: n.id,
    type: (n.data?.nodeType ?? n.type) as WorkflowNodeType,
    label: typeof n.data?.label === "string" ? n.data.label : undefined,
    position: {
      x: Math.round(n.position.x),
      y: Math.round(n.position.y)
    },
    config: structuredClone(n.data?.config ?? {})
  }));

  const wfEdges: WorkflowEdge[] = edges.value.map((e) => {
    const edge: WorkflowEdge = {
      id: e.id,
      source: e.source,
      target: e.target
    };
    if (typeof e.label === "string" && e.label.trim() !== "") {
      edge.label = e.label.trim();
    }
    if (typeof e.data?.branchKey === "string" && e.data.branchKey.trim() !== "") {
      edge.branchKey = e.data.branchKey.trim();
    }
    if (e.data?.isDefault === true) {
      edge.isDefault = true;
    }
    return edge;
  });

  const resolvedEntry =
    entryNodeId.value ||
    wfNodes.find((n) => n.type === "input")?.id ||
    wfNodes[0]?.id ||
    "";

  return {
    entryNodeId: resolvedEntry,
    nodes: wfNodes,
    edges: wfEdges
  };
}

const selectedNode = computed(() =>
  nodes.value.find((n) => n.id === selectedNodeId.value) ?? null
);

const selectedEdge = computed(() =>
  edges.value.find((e) => e.id === selectedEdgeId.value) ?? null
);

const selectedNodeType = computed<WorkflowNodeType | null>(() => {
  if (!selectedNode.value) return null;
  return (selectedNode.value.data?.nodeType ?? selectedNode.value.type) as WorkflowNodeType;
});

function getInputConfig(): InputNodeConfig {
  return (selectedNode.value?.data?.config ?? {}) as InputNodeConfig;
}

function getAiConfig(): AiNodeConfig {
  return (selectedNode.value?.data?.config ?? {}) as AiNodeConfig;
}

function getTriageConfig(): TriageNodeConfig {
  return (selectedNode.value?.data?.config ?? {}) as TriageNodeConfig;
}

function getDecisionConfig(): DecisionNodeConfig {
  const cfg = (selectedNode.value?.data?.config ?? {}) as Partial<DecisionNodeConfig>;
  if (!Array.isArray(cfg.rules)) {
    cfg.rules = [];
  }
  return cfg as DecisionNodeConfig;
}

function getCreateArticleConfig(): CreateArticleNodeConfig {
  return (selectedNode.value?.data?.config ?? {}) as CreateArticleNodeConfig;
}

function updateCsvConfig(key: "recipientAddresses" | "senderAllowlist", raw: string): void {
  if (!selectedNode.value) return;
  const list = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  selectedNode.value.data.config = {
    ...selectedNode.value.data.config,
    [key]: list
  };
}

function toggleTriageRole(role: string): void {
  if (!selectedNode.value) return;
  const current = Array.isArray(getTriageConfig().allowedRoles)
    ? [...(getTriageConfig().allowedRoles ?? [])]
    : [];
  const idx = current.indexOf(role);
  if (idx === -1) {
    current.push(role);
  } else {
    current.splice(idx, 1);
  }
  selectedNode.value.data.config = {
    ...selectedNode.value.data.config,
    allowedRoles: current
  };
}

function addDecisionRule(): void {
  if (!selectedNode.value) return;
  const cfg = getDecisionConfig();
  cfg.rules.push({
    field: "ai.confidence",
    operator: "gt",
    value: 0.8,
    branchKey: `branch_${cfg.rules.length + 1}`
  });
}

function removeDecisionRule(index: number): void {
  if (!selectedNode.value) return;
  const cfg = getDecisionConfig();
  cfg.rules.splice(index, 1);
}

function addNode(type: Exclude<WorkflowNodeType, "input">): void {
  const id = `node-${type}-${Date.now().toString(36)}`;
  const offset = nodes.value.length * 40;
  const defaultConfig: Record<string, unknown> =
    type === "ai"
      ? { prompt: "", generateDraft: false, enableWebSearch: true, maxUrls: 5 }
      : type === "triage"
        ? { allowedRoles: ["admin", "editor"], instructions: "" }
        : type === "decision"
          ? { rules: [] }
          : { contentType: "article", status: "draft" };

  nodes.value = [
    ...nodes.value,
    {
      id,
      type,
      position: { x: 240 + (offset % 400), y: 200 + (offset % 200) },
      data: {
        label: NODE_TYPE_META[type].title,
        nodeType: type,
        config: defaultConfig
      }
    }
  ];
  selectedNodeId.value = id;
  selectedEdgeId.value = null;
}

function deleteSelectedNode(): void {
  if (!selectedNodeId.value) return;
  const id = selectedNodeId.value;
  nodes.value = nodes.value.filter((n) => n.id !== id);
  edges.value = edges.value.filter((e) => e.source !== id && e.target !== id);
  if (entryNodeId.value === id) {
    entryNodeId.value = nodes.value.find((n) => n.type === "input")?.id ?? nodes.value[0]?.id ?? "";
  }
  selectedNodeId.value = null;
}

function deleteSelectedEdge(): void {
  if (!selectedEdgeId.value) return;
  const id = selectedEdgeId.value;
  edges.value = edges.value.filter((e) => e.id !== id);
  selectedEdgeId.value = null;
}

function onNodeClick(event: NodeMouseEvent): void {
  selectedNodeId.value = event.node.id;
  selectedEdgeId.value = null;
}

function onEdgeClick(event: EdgeMouseEvent): void {
  selectedEdgeId.value = event.edge.id;
  selectedNodeId.value = null;
}

function onPaneClick(): void {
  selectedNodeId.value = null;
  selectedEdgeId.value = null;
}

function onConnect(connection: Connection): void {
  if (!connection.source || !connection.target) return;
  const id = `edge-${connection.source}-${connection.target}-${Date.now().toString(36)}`;
  edges.value = [
    ...edges.value,
    {
      id,
      source: connection.source,
      target: connection.target,
      label: "",
      data: { branchKey: "", isDefault: false }
    }
  ];
  selectedEdgeId.value = id;
  selectedNodeId.value = null;
}

function onNodeDragStop(event: NodeDragEvent): void {
  const idx = nodes.value.findIndex((n) => n.id === event.node.id);
  if (idx !== -1) {
    nodes.value[idx].position = {
      x: Math.round(event.node.position.x),
      y: Math.round(event.node.position.y)
    };
  }
}

async function loadDefinition(): Promise<void> {
  loading.value = true;
  errorMessage.value = "";
  try {
    const [def, defsRes] = await Promise.all([
      fetchWorkflowDefinition(definitionId.value),
      fetchWorkflowDefinitions()
    ]);
    definition.value = def;
    name.value = def.name;
    description.value = def.description;
    enabled.value = def.enabled;
    entryNodeId.value = def.graph?.entryNodeId ?? "";
    imapConfigured.value = defsRes.imapConfigured;
    openaiConfigured.value = defsRes.openaiConfigured;
    nodes.value = toFlowNodes(def.graph?.nodes ?? []);
    edges.value = toFlowEdges(def.graph?.edges ?? []);
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : "Failed to load workflow definition.";
  } finally {
    loading.value = false;
  }
}

async function handleSave(): Promise<void> {
  if (!definition.value) return;
  saving.value = true;
  validationError.value = "";
  errorMessage.value = "";
  successMessage.value = "";
  try {
    const updated = await updateWorkflowDefinition(definition.value.id, {
      name: name.value.trim(),
      description: description.value.trim(),
      enabled: enabled.value,
      graph: buildWorkflowGraph()
    });
    definition.value = updated;
    successMessage.value = `Saved "${updated.name}" (v${updated.version}).`;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to save workflow.";
    if (msg.toLowerCase().includes("invalid workflow graph")) {
      validationError.value = msg;
    } else {
      errorMessage.value = msg;
    }
  } finally {
    saving.value = false;
  }
}

async function handleTestRun(): Promise<void> {
  if (!definition.value) return;
  running.value = true;
  runError.value = "";
  runResult.value = "";
  try {
    const urls = runUrls.value
      .split(",")
      .map((u) => u.trim())
      .filter(Boolean);
    const run = await runWorkflowDefinition(definition.value.id, {
      from: runFrom.value.trim() || undefined,
      subject: runSubject.value.trim() || undefined,
      bodyText: runBodyText.value.trim() || undefined,
      urls: urls.length > 0 ? urls : undefined,
      instructions: runInstructions.value.trim() || undefined
    });
    runResult.value = `Run created: ${run.id} (status: ${run.status})`;
  } catch (err) {
    runError.value = err instanceof Error ? err.message : "Failed to start test run.";
  } finally {
    running.value = false;
  }
}

onMounted(() => {
  void loadDefinition();
});
</script>

<template>
  <section class="flex h-[calc(100vh-4rem)] flex-col">
    <!-- Top toolbar -->
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-base-300 bg-base-100 px-4 py-3">
      <div class="flex flex-wrap items-center gap-3">
        <router-link to="/workflow/definitions" class="btn btn-ghost btn-xs">
          ← Workflows
        </router-link>
        <input
          v-model="name"
          type="text"
          class="input input-bordered input-sm w-60 font-medium"
          placeholder="Workflow name"
        />
        <label class="flex cursor-pointer items-center gap-2 text-xs">
          <input v-model="enabled" type="checkbox" class="toggle toggle-primary toggle-xs" />
          <span>Enabled</span>
        </label>
        <span
          class="badge badge-xs"
          :class="imapConfigured ? 'badge-success' : 'badge-warning'"
        >
          IMAP {{ imapConfigured ? "OK" : "Missing" }}
        </span>
        <span
          class="badge badge-xs"
          :class="openaiConfigured ? 'badge-success' : 'badge-warning'"
        >
          OpenAI {{ openaiConfigured ? "OK" : "Missing" }}
        </span>
      </div>

      <div class="flex items-center gap-2">
        <button class="btn btn-outline btn-sm" @click="showRunModal = true">
          Test Run
        </button>
        <button
          class="btn btn-primary btn-sm"
          :disabled="saving || loading"
          @click="handleSave"
        >
          {{ saving ? "Saving..." : "Save Workflow" }}
        </button>
      </div>
    </div>

    <!-- Inline errors / status -->
    <div v-if="validationError" class="alert alert-error rounded-none py-2 text-xs">
      <span><strong>DAG Validation Error:</strong> {{ validationError }}</span>
    </div>
    <div v-if="errorMessage" class="alert alert-error rounded-none py-2 text-xs">
      <span>{{ errorMessage }}</span>
    </div>
    <div v-if="successMessage" class="alert alert-success rounded-none py-2 text-xs">
      <span>{{ successMessage }}</span>
    </div>

    <!-- Main editor area -->
    <div v-if="loading" class="flex flex-1 items-center justify-center opacity-60">
      Loading workflow editor...
    </div>

    <div v-else class="flex min-h-0 flex-1">
      <!-- Node palette -->
      <aside class="w-44 shrink-0 space-y-2 border-r border-base-300 bg-base-100 p-3">
        <div class="text-xs font-semibold uppercase tracking-wide opacity-60">
          Add Node
        </div>
        <button class="btn btn-outline btn-xs w-full justify-start" @click="addNode('ai')">
          + AI Research
        </button>
        <button class="btn btn-outline btn-xs w-full justify-start" @click="addNode('triage')">
          + Triage
        </button>
        <button class="btn btn-outline btn-xs w-full justify-start" @click="addNode('decision')">
          + Decision
        </button>
        <button
          class="btn btn-outline btn-xs w-full justify-start"
          @click="addNode('create_article')"
        >
          + Create Article
        </button>
        <p class="pt-2 text-[11px] opacity-60">
          Drag nodes to position. Connect handles to add edges. Select a node or edge to edit.
        </p>
      </aside>

      <!-- Vue Flow Canvas -->
      <div class="relative min-w-0 flex-1 bg-base-200/40">
        <VueFlow
          v-model:nodes="nodes"
          v-model:edges="edges"
          fit-view-on-init
          @node-click="onNodeClick"
          @edge-click="onEdgeClick"
          @pane-click="onPaneClick"
          @connect="onConnect"
          @node-drag-stop="onNodeDragStop"
        >
          <Background />
          <Controls />

          <template
            v-for="nodeType in (['input', 'ai', 'triage', 'decision', 'create_article'] as WorkflowNodeType[])"
            :key="nodeType"
            #[`node-${nodeType}`]="nodeProps"
          >
            <div
              class="min-w-[160px] rounded-box border-2 bg-base-100 px-3 py-2 shadow-sm"
              :class="[
                NODE_TYPE_META[nodeType].borderClass,
                selectedNodeId === nodeProps.id ? 'ring-2 ring-primary' : ''
              ]"
            >
              <Handle v-if="nodeType !== 'input'" type="target" :position="Position.Left" />
              <div class="flex items-center justify-between gap-2">
                <span class="badge badge-xs" :class="NODE_TYPE_META[nodeType].badgeClass">
                  {{ NODE_TYPE_META[nodeType].title }}
                </span>
              </div>
              <div class="mt-1 text-xs font-semibold">
                {{ nodeProps.data?.label || NODE_TYPE_META[nodeType].title }}
              </div>
              <div class="font-mono text-[10px] opacity-50">{{ nodeProps.id }}</div>
              <Handle v-if="nodeType !== 'create_article'" type="source" :position="Position.Right" />
            </div>
          </template>
        </VueFlow>
      </div>

      <!-- Inline Config Drawer -->
      <aside
        v-if="selectedNode || selectedEdge"
        class="w-80 shrink-0 space-y-4 overflow-y-auto border-l border-base-300 bg-base-100 p-4"
      >
        <!-- Node Inspector -->
        <template v-if="selectedNode && selectedNodeType">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">
              {{ NODE_TYPE_META[selectedNodeType].title }} Node
            </h2>
            <button
              v-if="selectedNodeType !== 'input'"
              class="btn btn-ghost btn-xs text-error"
              @click="deleteSelectedNode"
            >
              Delete
            </button>
          </div>

          <label class="form-control">
            <span class="label-text text-xs font-medium">Label</span>
            <input
              v-model="selectedNode.data.label"
              type="text"
              class="input input-bordered input-xs"
            />
          </label>

          <!-- INPUT node config -->
          <template v-if="selectedNodeType === 'input'">
            <div class="rounded-box bg-base-200 p-2 text-[11px]">
              <div>
                <strong>IMAP status:</strong>
                {{ imapConfigured ? "Configured" : "Not configured" }}
              </div>
              <div class="mt-1 opacity-70">
                Credentials are read-only from <code>NEWSDIFY_SECRET_IMAP_*</code> env vars.
              </div>
            </div>
            <label class="form-control">
              <span class="label-text text-xs font-medium">Recipient Addresses (CSV)</span>
              <input
                type="text"
                class="input input-bordered input-xs"
                :value="(getInputConfig().recipientAddresses ?? []).join(', ')"
                placeholder="tips@example.com"
                @input="updateCsvConfig('recipientAddresses', ($event.target as HTMLInputElement).value)"
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-medium">Sender Allowlist (CSV)</span>
              <input
                type="text"
                class="input input-bordered input-xs"
                :value="(getInputConfig().senderAllowlist ?? []).join(', ')"
                placeholder="@trusted.org"
                @input="updateCsvConfig('senderAllowlist', ($event.target as HTMLInputElement).value)"
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-medium">Trusted Folder</span>
              <input
                v-model="(selectedNode.data.config as InputNodeConfig).trustedFolder"
                type="text"
                class="input input-bordered input-xs"
                placeholder="INBOX"
              />
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-medium">Processed Folder</span>
              <input
                v-model="(selectedNode.data.config as InputNodeConfig).processedFolder"
                type="text"
                class="input input-bordered input-xs"
                placeholder="Processed"
              />
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-xs">
              <input
                v-model="(selectedNode.data.config as InputNodeConfig).markSeen"
                type="checkbox"
                class="checkbox checkbox-xs"
              />
              <span>Mark processed emails as seen</span>
            </label>
          </template>

          <!-- AI node config -->
          <template v-else-if="selectedNodeType === 'ai'">
            <div class="rounded-box bg-base-200 p-2 text-[11px]">
              <div>
                <strong>OpenAI status:</strong>
                {{ openaiConfigured ? "Configured" : "Not configured" }}
              </div>
              <div class="mt-1 opacity-70">
                API key is read-only from <code>NEWSDIFY_SECRET_OPENAI_API_KEY</code>.
              </div>
            </div>
            <label class="form-control">
              <span class="label-text text-xs font-medium">Prompt</span>
              <textarea
                v-model="(selectedNode.data.config as AiNodeConfig).prompt"
                rows="4"
                class="textarea textarea-bordered textarea-xs"
              />
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-xs">
              <input
                v-model="(selectedNode.data.config as AiNodeConfig).enableWebSearch"
                type="checkbox"
                class="checkbox checkbox-xs"
              />
              <span>Enable Web Search</span>
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-xs">
              <input
                v-model="(selectedNode.data.config as AiNodeConfig).generateDraft"
                type="checkbox"
                class="checkbox checkbox-xs"
              />
              <span>Generate Draft Article</span>
            </label>
            <label class="form-control">
              <span class="label-text text-xs font-medium">Max URLs</span>
              <input
                v-model.number="(selectedNode.data.config as AiNodeConfig).maxUrls"
                type="number"
                min="0"
                max="20"
                class="input input-bordered input-xs"
              />
            </label>
          </template>

          <!-- TRIAGE node config -->
          <template v-else-if="selectedNodeType === 'triage'">
            <div class="space-y-1">
              <span class="text-xs font-medium">Allowed Roles</span>
              <div class="flex flex-wrap gap-3">
                <label
                  v-for="role in WORKFLOW_ROLES"
                  :key="role"
                  class="flex cursor-pointer items-center gap-1 text-xs"
                >
                  <input
                    type="checkbox"
                    class="checkbox checkbox-xs"
                    :checked="(getTriageConfig().allowedRoles ?? []).includes(role)"
                    @change="toggleTriageRole(role)"
                  />
                  <span>{{ role }}</span>
                </label>
              </div>
            </div>
            <label class="form-control">
              <span class="label-text text-xs font-medium">Instructions</span>
              <textarea
                v-model="(selectedNode.data.config as TriageNodeConfig).instructions"
                rows="3"
                class="textarea textarea-bordered textarea-xs"
              />
            </label>
          </template>

          <!-- DECISION node config -->
          <template v-else-if="selectedNodeType === 'decision'">
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium">Rules</span>
              <button class="btn btn-outline btn-xs" @click="addDecisionRule">
                + Rule
              </button>
            </div>
            <p class="text-[11px] opacity-60">
              Decision nodes require an outgoing <strong>default</strong> edge. Select an edge to mark it as Default or assign a Branch Key.
            </p>
            <div
              v-for="(rule, idx) in getDecisionConfig().rules"
              :key="idx"
              class="space-y-1.5 rounded-box border border-base-300 p-2"
            >
              <div class="flex justify-between">
                <span class="text-[11px] font-semibold">Rule {{ idx + 1 }}</span>
                <button class="text-[11px] text-error" @click="removeDecisionRule(idx)">
                  Remove
                </button>
              </div>
              <input
                v-model="rule.field"
                type="text"
                class="input input-bordered input-xs w-full font-mono"
                placeholder="ai.confidence"
              />
              <select
                v-model="rule.operator"
                class="select select-bordered select-xs w-full"
              >
                <option
                  v-for="op in (DECISION_OPERATORS as readonly DecisionOperator[])"
                  :key="op"
                  :value="op"
                >
                  {{ op }}
                </option>
              </select>
              <input
                v-if="rule.operator !== 'exists'"
                v-model="rule.value"
                type="text"
                class="input input-bordered input-xs w-full"
                placeholder="value"
              />
              <input
                v-model="rule.branchKey"
                type="text"
                class="input input-bordered input-xs w-full font-mono"
                placeholder="branchKey"
              />
            </div>
          </template>

          <!-- CREATE_ARTICLE node config -->
          <template v-else-if="selectedNodeType === 'create_article'">
            <label class="form-control">
              <span class="label-text text-xs font-medium">Default Content Type</span>
              <input
                v-model="(selectedNode.data.config as CreateArticleNodeConfig).contentType"
                type="text"
                class="input input-bordered input-xs"
                placeholder="article"
              />
            </label>
            <p class="text-[11px] opacity-60">
              Articles are always created in <code>draft</code> status.
            </p>
          </template>
        </template>

        <!-- Edge Inspector -->
        <template v-else-if="selectedEdge">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Edge</h2>
            <button class="btn btn-ghost btn-xs text-error" @click="deleteSelectedEdge">
              Delete
            </button>
          </div>
          <div class="text-xs opacity-70">
            {{ selectedEdge.source }} → {{ selectedEdge.target }}
          </div>
          <label class="form-control">
            <span class="label-text text-xs font-medium">Label</span>
            <input
              v-model="selectedEdge.label"
              type="text"
              class="input input-bordered input-xs"
            />
          </label>
          <label class="form-control">
            <span class="label-text text-xs font-medium">Branch Key</span>
            <input
              v-model="selectedEdge.data.branchKey"
              type="text"
              class="input input-bordered input-xs font-mono"
              placeholder="high_confidence"
            />
          </label>
          <label class="flex cursor-pointer items-center gap-2 text-xs">
            <input
              v-model="selectedEdge.data.isDefault"
              type="checkbox"
              class="checkbox checkbox-xs"
            />
            <span>Default fallback edge</span>
          </label>
        </template>
      </aside>
    </div>

    <!-- Test Run Modal -->
    <div v-if="showRunModal" class="modal modal-open">
      <div class="modal-box max-w-lg space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-semibold">Test Run Workflow</h2>
          <button class="btn btn-ghost btn-sm btn-circle" @click="showRunModal = false">
            ✕
          </button>
        </div>

        <div v-if="runError" class="alert alert-error text-xs">
          <span>{{ runError }}</span>
        </div>
        <div v-if="runResult" class="alert alert-success text-xs">
          <span>{{ runResult }}</span>
        </div>

        <label class="form-control">
          <span class="label-text text-xs font-medium">From Email</span>
          <input v-model="runFrom" type="email" class="input input-bordered input-sm" />
        </label>
        <label class="form-control">
          <span class="label-text text-xs font-medium">Subject</span>
          <input v-model="runSubject" type="text" class="input input-bordered input-sm" />
        </label>
        <label class="form-control">
          <span class="label-text text-xs font-medium">Body Text</span>
          <textarea v-model="runBodyText" rows="3" class="textarea textarea-bordered textarea-sm" />
        </label>
        <label class="form-control">
          <span class="label-text text-xs font-medium">Reference URLs (CSV)</span>
          <input
            v-model="runUrls"
            type="text"
            class="input input-bordered input-sm"
            placeholder="https://example.com/source"
          />
        </label>
        <label class="form-control">
          <span class="label-text text-xs font-medium">Extra Instructions</span>
          <input v-model="runInstructions" type="text" class="input input-bordered input-sm" />
        </label>

        <div class="modal-action">
          <button class="btn btn-ghost btn-sm" @click="showRunModal = false">
            Close
          </button>
          <button class="btn btn-primary btn-sm" :disabled="running" @click="handleTestRun">
            {{ running ? "Starting..." : "Start Test Run" }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
