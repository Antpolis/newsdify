import { redactSecrets } from "./env.ts";

export interface WpClientOptions {
  baseUrl: string;
  username?: string;
  password?: string;
  maxRetries?: number;
  baseDelayMs?: number;
}

export interface WpRequestOptions {
  query?: Record<string, string | number | undefined>;
}

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class WpClient {
  private readonly baseUrl: string;
  private readonly authHeader?: string;
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;
  private readonly secrets: string[];

  constructor(options: WpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    this.secrets = options.password ? [options.password] : [];
    if (options.username && options.password) {
      const token = Buffer.from(`${options.username}:${options.password}`, "utf8").toString("base64");
      this.authHeader = `Basic ${token}`;
      this.secrets.push(token);
    }
  }

  private buildUrl(endpoint: string, query?: Record<string, string | number | undefined>): string {
    const cleanEndpoint = endpoint.replace(/^\/+/, "");
    const url = new URL(`${this.baseUrl}/wp-json/wp/v2/${cleanEndpoint}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  async getPage<T>(
    endpoint: string,
    options: WpRequestOptions = {},
  ): Promise<{ items: T[]; totalPages: number; total: number }> {
    const url = this.buildUrl(endpoint, options.query);
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (this.authHeader) {
      headers.Authorization = this.authHeader;
    }

    let lastError: Error | undefined;
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await fetch(url, { method: "GET", headers });
        if (res.status === 401 || res.status === 403) {
          throw new Error(
            redactSecrets(`WP API auth error (${res.status}) for ${endpoint}`, this.secrets),
          );
        }
        if ((res.status === 429 || res.status >= 500) && attempt < this.maxRetries) {
          const retryAfter = Number(res.headers.get("retry-after") ?? "");
          const delayMs =
            Number.isFinite(retryAfter) && retryAfter > 0
              ? retryAfter * 1000
              : this.baseDelayMs * 2 ** (attempt - 1);
          await sleep(delayMs);
          continue;
        }
        if (!res.ok) {
          throw new Error(
            redactSecrets(`WP API error (${res.status}) for ${endpoint}`, this.secrets),
          );
        }
        const items = (await res.json()) as T[];
        const totalPages = Math.max(1, Number(res.headers.get("x-wp-totalpages") ?? "1") || 1);
        const total = Number(res.headers.get("x-wp-total") ?? String(items.length)) || items.length;
        return { items, totalPages, total };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        lastError = new Error(redactSecrets(message, this.secrets));
        if (message.includes("WP API auth error")) {
          throw lastError;
        }
        if (attempt < this.maxRetries) {
          await sleep(this.baseDelayMs * 2 ** (attempt - 1));
        }
      }
    }

    throw lastError ?? new Error(`WP API request failed for ${endpoint}`);
  }

  async getAll<T>(
    endpoint: string,
    query: Record<string, string | number | undefined> = {},
  ): Promise<T[]> {
    const perPage = Number(query.per_page ?? 100);
    const first = await this.getPage<T>(endpoint, {
      query: { ...query, per_page: perPage, page: 1 },
    });
    const all: T[] = [...first.items];

    for (let page = 2; page <= first.totalPages; page++) {
      const next = await this.getPage<T>(endpoint, {
        query: { ...query, per_page: perPage, page },
      });
      all.push(...next.items);
    }
    return all;
  }
}
