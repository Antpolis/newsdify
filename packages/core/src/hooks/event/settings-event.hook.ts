import { Service } from "@tsed/di";
import { EventHook } from "../event.hook.ts";

@Service()
export class SettingsEventHook extends EventHook {
  static readonly NAMESPACE = "settings" as const;
}
