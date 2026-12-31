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

import type { MetadataOption } from "./content-filter.hook.ts";

export const DEFAULT_TERM_TAXONOMIES: readonly MetadataOption[] = [
  { name: "category", label: "Category", pluralLabel: "Categories" },
  { name: "tag", label: "Tag", pluralLabel: "Tags" }
];

export const TERM_TAXONOMIES_FILTER = "term.taxonomies" as const;
export const TERM_BEFORE_SAVE_FILTER = "term.beforeSave" as const;

@Service()
export class TermFilterHook extends FilterHook {
  static readonly NAMESPACE = "term" as const;

  registerTaxonomies(
    handler: FilterCallback<MetadataOption[]>,
    sourceId = "core",
    order = 10
  ): void {
    this.register(TERM_TAXONOMIES_FILTER, handler, sourceId, order);
  }

  getTaxonomies(): Promise<MetadataOption[]> {
    return this.apply(TERM_TAXONOMIES_FILTER, [...DEFAULT_TERM_TAXONOMIES]);
  }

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
