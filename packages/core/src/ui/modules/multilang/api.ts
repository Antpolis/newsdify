import { apiFetch } from "../../api";
import type {
  MultiLangLocaleConfig,
  MultiLangLocaleDir,
  MultiLangSettings,
  TranslationEntityType,
  TranslationGroupResponse,
  TranslationSummary
} from "../../../modules/multilang/types";

export type {
  MultiLangLocaleConfig,
  MultiLangLocaleDir,
  MultiLangSettings,
  TranslationEntityType,
  TranslationGroupResponse,
  TranslationSummary
};

export interface UnlinkTranslationResponse {
  ok: boolean;
  entityId: string;
  translationGroupId: null;
}

export async function fetchMultiLangSettings(): Promise<MultiLangSettings> {
  const data = await apiFetch<{ settings: MultiLangSettings }>(
    "/api/admin/modules/multilang/settings"
  );
  return data.settings;
}

export async function updateMultiLangSettings(
  settings: MultiLangSettings
): Promise<MultiLangSettings> {
  const data = await apiFetch<{ settings: MultiLangSettings }>(
    "/api/admin/modules/multilang/settings",
    {
      method: "PUT",
      body: JSON.stringify(settings)
    }
  );
  return data.settings;
}

export async function fetchEntityTranslations(
  entityKind: TranslationEntityType,
  entityId: string
): Promise<TranslationGroupResponse> {
  return apiFetch<TranslationGroupResponse>(
    `/api/admin/modules/multilang/translations/${entityKind}/${encodeURIComponent(entityId)}`
  );
}

export async function linkEntityTranslation(
  entityKind: TranslationEntityType,
  entityId: string,
  targetId: string
): Promise<TranslationGroupResponse> {
  return apiFetch<TranslationGroupResponse>(
    `/api/admin/modules/multilang/translations/${entityKind}/${encodeURIComponent(entityId)}/link`,
    {
      method: "POST",
      body: JSON.stringify({ targetId })
    }
  );
}

export async function unlinkEntityTranslation(
  entityKind: TranslationEntityType,
  entityId: string
): Promise<UnlinkTranslationResponse> {
  return apiFetch<UnlinkTranslationResponse>(
    `/api/admin/modules/multilang/translations/${entityKind}/${encodeURIComponent(entityId)}/link`,
    {
      method: "DELETE"
    }
  );
}

export async function fetchContentTranslations(
  contentId: string
): Promise<TranslationGroupResponse> {
  return fetchEntityTranslations("content", contentId);
}

export async function linkContentTranslation(
  contentId: string,
  targetId: string
): Promise<TranslationGroupResponse> {
  return linkEntityTranslation("content", contentId, targetId);
}

export async function unlinkContentTranslation(
  contentId: string
): Promise<UnlinkTranslationResponse> {
  return unlinkEntityTranslation("content", contentId);
}

export async function fetchTermTranslations(
  termId: string
): Promise<TranslationGroupResponse> {
  return fetchEntityTranslations("term", termId);
}

export async function linkTermTranslation(
  termId: string,
  targetId: string
): Promise<TranslationGroupResponse> {
  return linkEntityTranslation("term", termId, targetId);
}

export async function unlinkTermTranslation(
  termId: string
): Promise<UnlinkTranslationResponse> {
  return unlinkEntityTranslation("term", termId);
}
