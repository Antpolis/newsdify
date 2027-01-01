import { eq } from "drizzle-orm";
import type { NewsdifyDatabase } from "../../db/client.js";
import { settings } from "../../db/schema/settings.js";
import { WORKFLOW_SETTINGS_NAMESPACE, type WorkflowSettings } from "./types.js";
import { normalizeWorkflowSettings } from "./validation.js";

export class WorkflowSettingsStorage {
  constructor(private readonly db: NewsdifyDatabase) {}

  async getSettings(): Promise<WorkflowSettings> {
    const [row] = await this.db
      .select({ data: settings.data })
      .from(settings)
      .where(eq(settings.namespace, WORKFLOW_SETTINGS_NAMESPACE))
      .limit(1);
    return normalizeWorkflowSettings(row?.data ?? null);
  }

  async saveSettings(data: WorkflowSettings): Promise<WorkflowSettings> {
    const now = new Date();
    const payload = data as unknown as Record<string, unknown>;
    await this.db
      .insert(settings)
      .values({ namespace: WORKFLOW_SETTINGS_NAMESPACE, data: payload, updatedAt: now })
      .onConflictDoUpdate({
        target: settings.namespace,
        set: { data: payload, updatedAt: now }
      });
    return data;
  }
}
