import { Service } from "@tsed/di";
import { FilterHook, type FilterCallback } from "../filter.hook.ts";

export interface TermSavePayload {
  taxonomy: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  coverMediaId: string | null;
}

export const TERM_BEFORE_SAVE_FILTER = "term.beforeSave" as const;

@Service()
export class TermFilterHook extends FilterHook {
  static readonly NAMESPACE = "term" as const;

  registerBeforeSave(
    handler: FilterCallback<TermSavePayload>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(TERM_BEFORE_SAVE_FILTER, handler, sourceId, order);
  }

  beforeSave(payload: TermSavePayload): Promise<TermSavePayload> {
    return this.apply(TERM_BEFORE_SAVE_FILTER, payload);
  }
}
