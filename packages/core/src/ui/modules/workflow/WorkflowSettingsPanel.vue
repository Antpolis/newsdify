<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { ApiError } from "../../api";
import { authState } from "../../auth";
import {
  DEFAULT_WORKFLOW_SETTINGS,
  WORKFLOW_ROLES,
  WORKFLOW_STATUS_OPTIONS,
  fetchWorkflowSettings,
  sendWorkflowTestEmail,
  updateWorkflowSettings,
  type WorkflowSettings
} from "./api";

const isAdmin = computed(() => authState.user?.role === "admin");

const loading = ref(true);
const saving = ref(false);
const testingEmail = ref(false);
const error = ref<string | null>(null);
const saved = ref(false);
const testEmailStatus = ref<{ ok: boolean; message: string } | null>(null);
const smtpConfigured = ref(false);

const availableContentTypes = ref<string[]>(["article", "page"]);
const newContentType = ref("");

const form = reactive<WorkflowSettings>({
  enabledContentTypes: [...DEFAULT_WORKFLOW_SETTINGS.enabledContentTypes],
  roleStatusPermissions: {
    admin: [...DEFAULT_WORKFLOW_SETTINGS.roleStatusPermissions.admin],
    editor: [...DEFAULT_WORKFLOW_SETTINGS.roleStatusPermissions.editor],
    author: [...DEFAULT_WORKFLOW_SETTINGS.roleStatusPermissions.author]
  },
  approverRoles: [...DEFAULT_WORKFLOW_SETTINGS.approverRoles],
  requiredApprovals: DEFAULT_WORKFLOW_SETTINGS.requiredApprovals,
  smtp: { ...DEFAULT_WORKFLOW_SETTINGS.smtp }
});

function applySettings(settings: WorkflowSettings, configured: boolean): void {
  const types = settings.enabledContentTypes?.length
    ? [...settings.enabledContentTypes]
    : ["article"];
  form.enabledContentTypes = types;
  for (const type of types) {
    if (!availableContentTypes.value.includes(type)) {
      availableContentTypes.value.push(type);
    }
  }

  const nextPerms: Record<string, string[]> = {};
  for (const role of WORKFLOW_ROLES) {
    nextPerms[role] = [...(settings.roleStatusPermissions?.[role] ?? [])];
  }
  form.roleStatusPermissions = nextPerms;

  form.approverRoles = [...(settings.approverRoles ?? ["admin", "editor"])];
  form.requiredApprovals = settings.requiredApprovals ?? 1;
  form.smtp = {
    enabled: settings.smtp?.enabled === true,
    host: settings.smtp?.host ?? "",
    port: Number(settings.smtp?.port) || 587,
    secure: settings.smtp?.secure === true,
    username: settings.smtp?.username ?? "",
    fromEmail: settings.smtp?.fromEmail ?? "",
    fromName: settings.smtp?.fromName ?? "Newsdify Editorial"
  };
  smtpConfigured.value = configured;
}

function hasRoleStatus(role: string, status: string): boolean {
  return form.roleStatusPermissions[role]?.includes(status) ?? false;
}

function toggleRoleStatus(role: string, status: string, checked: boolean): void {
  const current = new Set(form.roleStatusPermissions[role] ?? []);
  if (checked) {
    current.add(status);
  } else {
    current.delete(status);
  }
  form.roleStatusPermissions[role] = Array.from(current);
}

function toggleContentType(type: string, checked: boolean): void {
  const current = new Set(form.enabledContentTypes);
  if (checked) {
    current.add(type);
  } else {
    current.delete(type);
  }
  form.enabledContentTypes = Array.from(current);
}

function addContentType(): void {
  const type = newContentType.value.trim().toLowerCase();
  if (!type) return;
  if (!availableContentTypes.value.includes(type)) {
    availableContentTypes.value.push(type);
  }
  if (!form.enabledContentTypes.includes(type)) {
    form.enabledContentTypes.push(type);
  }
  newContentType.value = "";
}

function toggleApproverRole(role: string, checked: boolean): void {
  const current = new Set(form.approverRoles);
  if (checked) {
    current.add(role);
  } else {
    current.delete(role);
  }
  form.approverRoles = Array.from(current);
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    const res = await fetchWorkflowSettings();
    applySettings(res.settings, res.smtpConfigured);
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to load workflow settings";
  } finally {
    loading.value = false;
  }
}

async function save(): Promise<void> {
  if (!isAdmin.value) return;
  error.value = null;
  saved.value = false;

  if (form.enabledContentTypes.length === 0) {
    error.value = "Select at least one content type for editorial workflow.";
    return;
  }
  if (form.approverRoles.length === 0) {
    error.value = "Select at least one approver role.";
    return;
  }
  if (!Number.isInteger(form.requiredApprovals) || form.requiredApprovals < 1) {
    error.value = "Required approvals must be a whole number of at least 1.";
    return;
  }

  saving.value = true;
  try {
    const payload: WorkflowSettings = {
      enabledContentTypes: [...form.enabledContentTypes],
      roleStatusPermissions: Object.fromEntries(
        WORKFLOW_ROLES.map((role) => [role, [...(form.roleStatusPermissions[role] ?? [])]])
      ),
      approverRoles: [...form.approverRoles],
      requiredApprovals: form.requiredApprovals,
      smtp: {
        enabled: form.smtp.enabled,
        host: form.smtp.host.trim(),
        port: Number(form.smtp.port) || 587,
        secure: form.smtp.secure,
        username: form.smtp.username.trim(),
        fromEmail: form.smtp.fromEmail.trim(),
        fromName: form.smtp.fromName.trim() || "Newsdify Editorial"
      }
    };
    const res = await updateWorkflowSettings(payload);
    applySettings(res.settings, res.smtpConfigured);
    saved.value = true;
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to save workflow settings";
  } finally {
    saving.value = false;
  }
}

async function sendTestEmail(): Promise<void> {
  if (!isAdmin.value) return;
  testingEmail.value = true;
  testEmailStatus.value = null;
  try {
    const res = await sendWorkflowTestEmail();
    testEmailStatus.value = {
      ok: res.ok !== false,
      message: res.message ?? "Test email sent successfully."
    };
  } catch (err) {
    testEmailStatus.value = {
      ok: false,
      message: err instanceof ApiError ? err.message : "Failed to send test email."
    };
  } finally {
    testingEmail.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="card workflow-settings-panel">
    <div class="section-header">
      <div>
        <h2>Editorial Workflow Settings</h2>
        <p class="muted">
          Configure which content types require editorial review, role status permissions,
          approval thresholds, and non-secret SMTP notification settings.
        </p>
      </div>
      <span v-if="!isAdmin" class="badge">Read-only (admin required to save)</span>
    </div>

    <div v-if="loading" class="muted">Loading workflow settings…</div>
    <template v-else>
      <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
      <div v-if="saved" class="alert alert-success" role="status">
        Workflow settings saved successfully.
      </div>

      <form class="form-grid" @submit.prevent="save">
        <fieldset class="fieldset" :disabled="!isAdmin || saving">
          <legend>Enabled Content Types</legend>
          <div class="checkbox-group">
            <label
              v-for="type in availableContentTypes"
              :key="type"
              class="checkbox-row"
            >
              <input
                type="checkbox"
                :checked="form.enabledContentTypes.includes(type)"
                @change="toggleContentType(type, ($event.target as HTMLInputElement).checked)"
              />
              <span><code>{{ type }}</code></span>
            </label>
          </div>
          <div v-if="isAdmin" class="inline-add">
            <input
              v-model="newContentType"
              type="text"
              placeholder="Add content type (e.g. newsletter)"
            />
            <button type="button" class="btn btn-secondary" @click="addContentType">
              Add type
            </button>
          </div>
        </fieldset>

        <fieldset class="fieldset" :disabled="!isAdmin || saving">
          <legend>Role Status Permissions</legend>
          <p class="muted small">
            Controls which target statuses each role may transition content into.
            <strong>Post-publish edit note:</strong> edits to already-published content still
            go through editorial review and approval instead of bypassing this policy.
          </p>
          <div class="table-wrap">
            <table class="matrix-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th v-for="status in WORKFLOW_STATUS_OPTIONS" :key="status">
                    <code>{{ status }}</code>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="role in WORKFLOW_ROLES" :key="role">
                  <td><strong>{{ role }}</strong></td>
                  <td
                    v-for="status in WORKFLOW_STATUS_OPTIONS"
                    :key="`${role}-${status}`"
                    class="matrix-cell"
                  >
                    <input
                      type="checkbox"
                      :aria-label="`${role} can set ${status}`"
                      :checked="hasRoleStatus(role, status)"
                      @change="
                        toggleRoleStatus(
                          role,
                          status,
                          ($event.target as HTMLInputElement).checked
                        )
                      "
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </fieldset>

        <fieldset class="fieldset" :disabled="!isAdmin || saving">
          <legend>Approval Policy</legend>
          <div class="form-row">
            <span class="field-label">Approver Roles</span>
            <div class="checkbox-group">
              <label
                v-for="role in WORKFLOW_ROLES"
                :key="`approver-${role}`"
                class="checkbox-row"
              >
                <input
                  type="checkbox"
                  :checked="form.approverRoles.includes(role)"
                  @change="
                    toggleApproverRole(role, ($event.target as HTMLInputElement).checked)
                  "
                />
                <span>{{ role }}</span>
              </label>
            </div>
          </div>
          <div class="form-row">
            <label for="workflow-required-approvals">Required Approvals</label>
            <input
              id="workflow-required-approvals"
              v-model.number="form.requiredApprovals"
              type="number"
              min="1"
              step="1"
            />
          </div>
        </fieldset>

        <fieldset class="fieldset" :disabled="!isAdmin || saving">
          <legend>SMTP Notifications (Non-Secret)</legend>
          <div class="smtp-status-row">
            <span class="muted small">SMTP Credentials Status:</span>
            <span
              class="badge"
              :class="smtpConfigured ? 'badge-success' : 'badge-warn'"
            >
              {{ smtpConfigured ? "Configured" : "Not configured" }}
            </span>
          </div>
          <p class="muted small">
            SMTP passwords and secrets are never stored in the database. Configure them via
            <code>NEWSDIFY_SECRET_SMTP_*</code> environment variables (e.g.
            <code>NEWSDIFY_SECRET_SMTP_HOST</code>, <code>NEWSDIFY_SECRET_SMTP_USER</code>,
            <code>NEWSDIFY_SECRET_SMTP_PASS</code>).
          </p>

          <label class="checkbox-row">
            <input v-model="form.smtp.enabled" type="checkbox" />
            <span>Enable email notifications</span>
          </label>

          <div class="form-row">
            <label for="workflow-smtp-host">SMTP Host</label>
            <input
              id="workflow-smtp-host"
              v-model="form.smtp.host"
              type="text"
              placeholder="smtp.example.com"
            />
          </div>
          <div class="form-row-inline">
            <div class="form-row">
              <label for="workflow-smtp-port">SMTP Port</label>
              <input
                id="workflow-smtp-port"
                v-model.number="form.smtp.port"
                type="number"
                min="1"
                max="65535"
              />
            </div>
            <label class="checkbox-row inline-checkbox">
              <input v-model="form.smtp.secure" type="checkbox" />
              <span>Use TLS (secure)</span>
            </label>
          </div>
          <div class="form-row">
            <label for="workflow-smtp-username">SMTP Username</label>
            <input
              id="workflow-smtp-username"
              v-model="form.smtp.username"
              type="text"
              placeholder="noreply@example.com"
            />
          </div>
          <div class="form-row">
            <label for="workflow-smtp-from-email">From Email</label>
            <input
              id="workflow-smtp-from-email"
              v-model="form.smtp.fromEmail"
              type="email"
              placeholder="editorial@example.com"
            />
          </div>
          <div class="form-row">
            <label for="workflow-smtp-from-name">From Name</label>
            <input
              id="workflow-smtp-from-name"
              v-model="form.smtp.fromName"
              type="text"
              placeholder="Newsdify Editorial"
            />
          </div>

          <div v-if="isAdmin" class="test-email-row">
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="testingEmail || saving"
              @click="sendTestEmail"
            >
              {{ testingEmail ? "Sending…" : "Send Test Email" }}
            </button>
            <span
              v-if="testEmailStatus"
              class="small"
              :class="testEmailStatus.ok ? 'text-success' : 'text-error'"
              role="status"
            >
              {{ testEmailStatus.message }}
            </span>
          </div>
        </fieldset>

        <div v-if="isAdmin" class="form-actions">
          <button type="submit" class="btn btn-primary" :disabled="saving">
            {{ saving ? "Saving…" : "Save Workflow Settings" }}
          </button>
        </div>
      </form>
    </template>
  </section>
</template>

<style scoped>
.section-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 1rem;
}

.form-grid {
  display: grid;
  gap: 1rem;
}

.fieldset {
  border: 1px solid var(--border-color, #e2e8f0);
  border-radius: 6px;
  padding: 1rem;
  display: grid;
  gap: 0.75rem;
}

.fieldset legend {
  font-weight: 600;
  padding: 0 0.35rem;
}

.checkbox-group {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 400;
}

.inline-add {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.form-row {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.form-row-inline {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  align-items: flex-end;
}

.inline-checkbox {
  padding-bottom: 0.45rem;
}

.field-label {
  font-weight: 600;
  font-size: 0.9rem;
}

.table-wrap {
  overflow-x: auto;
}

.matrix-table {
  width: 100%;
  border-collapse: collapse;
}

.matrix-table th,
.matrix-table td {
  padding: 0.45rem 0.5rem;
  border-bottom: 1px solid var(--border-color, #e2e8f0);
  text-align: left;
}

.matrix-cell {
  text-align: center;
}

.smtp-status-row,
.test-email-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
}

.alert {
  padding: 0.75rem 1rem;
  border-radius: 6px;
  margin-bottom: 1rem;
}

.alert-error {
  background: #fef2f2;
  color: #991b1b;
  border: 1px solid #fecaca;
}

.alert-success {
  background: #f0fdf4;
  color: #166534;
  border: 1px solid #bbf7d0;
}

.badge {
  font-size: 0.75rem;
  padding: 0.25rem 0.6rem;
  border-radius: 999px;
  background: #f1f5f9;
  color: #475569;
  white-space: nowrap;
}

.badge-success {
  background: #dcfce7;
  color: #166534;
}

.badge-warn {
  background: #fef3c7;
  color: #92400e;
}

.text-success {
  color: #166534;
}

.text-error {
  color: #991b1b;
}

.small {
  font-size: 0.85rem;
}
</style>
