import { Inject, Service } from "@tsed/di";
import { eq } from "drizzle-orm";
import { NEWSDIFY_DB, type NewsdifyDatabase } from "../db/client.ts";
import { settings } from "../db/schema/settings.ts";
import { SettingsEventHook } from "../hooks/event/settings-event.hook.ts";
import { SettingsFilterHook } from "../hooks/filter/settings-filter.hook.ts";
import { BaseRepository } from "./base.repo.ts";

@Service()
export class SettingsRepository extends BaseRepository<Record<string, unknown>> {
  constructor(
    @Inject(NEWSDIFY_DB) private readonly db: NewsdifyDatabase,
    @Inject(SettingsEventHook) private readonly settingsEventHook?: SettingsEventHook,
    @Inject(SettingsFilterHook) private readonly settingsFilterHook?: SettingsFilterHook
  ) {
    super();
  }

  override getById(id: string): Promise<Record<string, unknown> | null> {
    return this.getByNamespace(id);
  }

  async getByNamespace(namespace: string): Promise<Record<string, unknown> | null> {
    const [row] = await this.db
      .select({ data: settings.data })
      .from(settings)
      .where(eq(settings.namespace, namespace))
      .limit(1);
    return row ? row.data : null;
  }

  async upsertNamespace(
    namespace: string,
    data: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const now = new Date();
    const [row] = await this.db
      .insert(settings)
      .values({ namespace, data, updatedAt: now })
      .onConflictDoUpdate({
        target: settings.namespace,
        set: { data, updatedAt: now }
      })
      .returning({ data: settings.data });
    return row?.data ?? data;
  }
}
