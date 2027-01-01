import {
  DEFAULT_WORKFLOW_SETTINGS,
  type WorkflowSettings,
  type WorkflowSmtpSettings
} from "./types.ts";

const FORBIDDEN_SECRET_KEY_PATTERN = /(password|secret|token|api[-_]?key)/i;

export class WorkflowSettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkflowSettingsValidationError";
  }
}

function assertPlainObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new WorkflowSettingsValidationError(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function assertNoSecretKeys(obj: Record<string, unknown>, prefix = "settings"): void {
  for (const [key, val] of Object.entries(obj)) {
    if (FORBIDDEN_SECRET_KEY_PATTERN.test(key)) {
      throw new WorkflowSettingsValidationError(
        `${prefix}.${key} is not allowed. SMTP passwords and secrets must be provided via NEWSDIFY_SECRET_* env vars, never persisted in settings.`
      );
    }
    if (val && typeof val === "object" && !Array.isArray(val)) {
      assertNoSecretKeys(val as Record<string, unknown>, `${prefix}.${key}`);
    }
  }
}

function validateStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    throw new WorkflowSettingsValidationError(`${label} must be an array of non-empty strings.`);
  }
  return Array.from(new Set(value.map((item) => item.trim())));
}

function validateRoleStatusPermissions(value: unknown): Record<string, string[]> {
  const obj = assertPlainObject(value, "roleStatusPermissions");
  const result: Record<string, string[]> = {};
  for (const [role, statuses] of Object.entries(obj)) {
    const trimmedRole = role.trim();
    if (!trimmedRole) {
      throw new WorkflowSettingsValidationError("roleStatusPermissions keys must be non-empty.");
    }
    result[trimmedRole] = validateStringArray(statuses, `roleStatusPermissions.${trimmedRole}`);
  }
  return result;
}

function validateSmtpSettings(value: unknown): WorkflowSmtpSettings {
  const obj = assertPlainObject(value, "smtp");
  assertNoSecretKeys(obj, "smtp");

  const enabled = obj.enabled ?? DEFAULT_WORKFLOW_SETTINGS.smtp.enabled;
  if (typeof enabled !== "boolean") {
    throw new WorkflowSettingsValidationError("smtp.enabled must be a boolean.");
  }

  const host = obj.host ?? DEFAULT_WORKFLOW_SETTINGS.smtp.host;
  if (typeof host !== "string") {
    throw new WorkflowSettingsValidationError("smtp.host must be a string.");
  }

  const port = obj.port ?? DEFAULT_WORKFLOW_SETTINGS.smtp.port;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new WorkflowSettingsValidationError("smtp.port must be an integer between 1 and 65535.");
  }

  const secure = obj.secure ?? DEFAULT_WORKFLOW_SETTINGS.smtp.secure;
  if (typeof secure !== "boolean") {
    throw new WorkflowSettingsValidationError("smtp.secure must be a boolean.");
  }

  const username = obj.username ?? DEFAULT_WORKFLOW_SETTINGS.smtp.username;
  if (typeof username !== "string") {
    throw new WorkflowSettingsValidationError("smtp.username must be a string.");
  }

  const fromEmail = obj.fromEmail ?? DEFAULT_WORKFLOW_SETTINGS.smtp.fromEmail;
  if (typeof fromEmail !== "string") {
    throw new WorkflowSettingsValidationError("smtp.fromEmail must be a string.");
  }

  const fromName = obj.fromName ?? DEFAULT_WORKFLOW_SETTINGS.smtp.fromName;
  if (typeof fromName !== "string") {
    throw new WorkflowSettingsValidationError("smtp.fromName must be a string.");
  }

  return {
    enabled,
    host: host.trim(),
    port,
    secure,
    username: username.trim(),
    fromEmail: fromEmail.trim(),
    fromName: fromName.trim()
  };
}

export function validateWorkflowSettings(input: unknown): WorkflowSettings {
  const obj = assertPlainObject(input, "settings");
  assertNoSecretKeys(obj, "settings");

  const enabledContentTypes =
    obj.enabledContentTypes !== undefined
      ? validateStringArray(obj.enabledContentTypes, "enabledContentTypes")
      : [...DEFAULT_WORKFLOW_SETTINGS.enabledContentTypes];

  const roleStatusPermissions =
    obj.roleStatusPermissions !== undefined
      ? validateRoleStatusPermissions(obj.roleStatusPermissions)
      : structuredClone(DEFAULT_WORKFLOW_SETTINGS.roleStatusPermissions);

  const approverRoles =
    obj.approverRoles !== undefined
      ? validateStringArray(obj.approverRoles, "approverRoles")
      : [...DEFAULT_WORKFLOW_SETTINGS.approverRoles];

  const requiredApprovals =
    obj.requiredApprovals !== undefined
      ? obj.requiredApprovals
      : DEFAULT_WORKFLOW_SETTINGS.requiredApprovals;
  if (
    typeof requiredApprovals !== "number" ||
    !Number.isInteger(requiredApprovals) ||
    requiredApprovals < 1
  ) {
    throw new WorkflowSettingsValidationError("requiredApprovals must be an integer >= 1.");
  }

  const smtp =
    obj.smtp !== undefined
      ? validateSmtpSettings(obj.smtp)
      : { ...DEFAULT_WORKFLOW_SETTINGS.smtp };

  return {
    enabledContentTypes,
    roleStatusPermissions,
    approverRoles,
    requiredApprovals,
    smtp
  };
}

export function normalizeWorkflowSettings(
  stored: Record<string, unknown> | null | undefined
): WorkflowSettings {
  if (!stored) {
    return structuredClone(DEFAULT_WORKFLOW_SETTINGS);
  }
  return validateWorkflowSettings(stored);
}
