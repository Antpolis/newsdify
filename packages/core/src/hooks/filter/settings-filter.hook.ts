import { Service } from "@tsed/di";
import { FilterHook } from "../filter.hook.ts";

@Service()
export class SettingsFilterHook extends FilterHook {
  static readonly NAMESPACE = "settings" as const;
}
