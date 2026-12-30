import { apiFetch } from "../../api";
import type {
  SeoGlobalSettings,
  SeoIdentity,
  SeoRobotsDirectives,
  SeoTitleTemplates
} from "../../../modules/seo/types";

export type {
  SeoGlobalSettings,
  SeoIdentity,
  SeoRobotsDirectives,
  SeoTitleTemplates
};

export interface RedirectRecord {
  id: string;
  fromPath: string;
  toPath: string;
  statusCode: number;
  createdAt: string;
}

export interface RedirectPagination {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface RedirectListResponse {
  items: RedirectRecord[];
  pagination: RedirectPagination;
}

export interface RedirectInput {
  fromPath: string;
  toPath: string;
  statusCode: number;
}

export async function fetchSeoSettings(): Promise<SeoGlobalSettings> {
  const data = await apiFetch<{ settings: SeoGlobalSettings }>(
    "/api/admin/modules/seo/settings"
  );
  return data.settings;
}

export async function updateSeoSettings(
  settings: SeoGlobalSettings
): Promise<SeoGlobalSettings> {
  const data = await apiFetch<{ settings: SeoGlobalSettings }>(
    "/api/admin/modules/seo/settings",
    {
      method: "PUT",
      body: JSON.stringify(settings)
    }
  );
  return data.settings;
}

export async function fetchRedirects(params: {
  q?: string;
  page?: number;
  perPage?: number;
} = {}): Promise<RedirectListResponse> {
  const searchParams = new URLSearchParams();
  if (params.q && params.q.trim()) {
    searchParams.set("q", params.q.trim());
  }
  if (params.page) {
    searchParams.set("page", String(params.page));
  }
  if (params.perPage) {
    searchParams.set("perPage", String(params.perPage));
  }
  const qs = searchParams.toString();
  const path = qs
    ? `/api/admin/modules/seo/redirects?${qs}`
    : "/api/admin/modules/seo/redirects";
  return apiFetch<RedirectListResponse>(path);
}

export async function createRedirect(input: RedirectInput): Promise<RedirectRecord> {
  const data = await apiFetch<{ redirect: RedirectRecord }>(
    "/api/admin/modules/seo/redirects",
    {
      method: "POST",
      body: JSON.stringify(input)
    }
  );
  return data.redirect;
}

export async function updateRedirect(
  id: string,
  input: RedirectInput
): Promise<RedirectRecord> {
  const data = await apiFetch<{ redirect: RedirectRecord }>(
    `/api/admin/modules/seo/redirects/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify(input)
    }
  );
  return data.redirect;
}

export async function deleteRedirect(id: string): Promise<void> {
  await apiFetch<{ deleted: boolean }>(
    `/api/admin/modules/seo/redirects/${encodeURIComponent(id)}`,
    {
      method: "DELETE"
    }
  );
}
