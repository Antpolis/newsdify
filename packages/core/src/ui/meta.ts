import { reactive } from "vue";
import { apiFetch } from "./api";

export interface MetadataOption {
  name: string;
  label: string;
  pluralLabel?: string;
  description?: string;
}

export const DEFAULT_META = {
  contentTypes: [
    { name: "article", label: "Article", pluralLabel: "Articles" },
    { name: "page", label: "Page", pluralLabel: "Pages" }
  ] as MetadataOption[],
  contentStatuses: [
    { name: "draft", label: "Draft" },
    { name: "published", label: "Published" }
  ] as MetadataOption[],
  taxonomies: [
    { name: "category", label: "Category", pluralLabel: "Categories" },
    { name: "tag", label: "Tag", pluralLabel: "Tags" }
  ] as MetadataOption[],
  roles: [
    { name: "admin", label: "Administrator" },
    { name: "editor", label: "Editor" },
    { name: "author", label: "Author" }
  ] as MetadataOption[]
};

export const metaState = reactive<{
  initialized: boolean;
  loading: boolean;
  contentTypes: MetadataOption[];
  contentStatuses: MetadataOption[];
  taxonomies: MetadataOption[];
  roles: MetadataOption[];
}>({
  initialized: false,
  loading: false,
  contentTypes: [...DEFAULT_META.contentTypes],
  contentStatuses: [...DEFAULT_META.contentStatuses],
  taxonomies: [...DEFAULT_META.taxonomies],
  roles: [...DEFAULT_META.roles]
});

export async function loadMeta(): Promise<void> {
  metaState.loading = true;
  try {
    const data = await apiFetch<{
      contentTypes?: MetadataOption[];
      contentStatuses?: MetadataOption[];
      taxonomies?: MetadataOption[];
      roles?: MetadataOption[];
    }>("/api/admin/meta");
    metaState.contentTypes =
      Array.isArray(data.contentTypes) && data.contentTypes.length > 0
        ? data.contentTypes
        : [...DEFAULT_META.contentTypes];
    metaState.contentStatuses =
      Array.isArray(data.contentStatuses) && data.contentStatuses.length > 0
        ? data.contentStatuses
        : [...DEFAULT_META.contentStatuses];
    metaState.taxonomies =
      Array.isArray(data.taxonomies) && data.taxonomies.length > 0
        ? data.taxonomies
        : [...DEFAULT_META.taxonomies];
    metaState.roles =
      Array.isArray(data.roles) && data.roles.length > 0
        ? data.roles
        : [...DEFAULT_META.roles];
  } catch {
    metaState.contentTypes = [...DEFAULT_META.contentTypes];
    metaState.contentStatuses = [...DEFAULT_META.contentStatuses];
    metaState.taxonomies = [...DEFAULT_META.taxonomies];
    metaState.roles = [...DEFAULT_META.roles];
  } finally {
    metaState.initialized = true;
    metaState.loading = false;
  }
}

export function clearMeta(): void {
  metaState.initialized = false;
  metaState.loading = false;
  metaState.contentTypes = [...DEFAULT_META.contentTypes];
  metaState.contentStatuses = [...DEFAULT_META.contentStatuses];
  metaState.taxonomies = [...DEFAULT_META.taxonomies];
  metaState.roles = [...DEFAULT_META.roles];
}
