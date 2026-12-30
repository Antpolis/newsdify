import { redactSecrets } from "./env.ts";

export interface NewsdifyClientOptions {
  baseUrl: string;
}

export interface NewsdifyResponse<T = unknown> {
  status: number;
  data: T;
}

export interface LoginResult {
  user?: {
    id: string;
    email: string;
    role: string;
  };
}

export class NewsdifyClient {
  private readonly baseUrl: string;
  private readonly cookies = new Map<string, string>();
  private readonly secrets: string[] = [];

  constructor(options: NewsdifyClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
  }

  private captureCookies(res: Response): void {
    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : res.headers.get("set-cookie")
          ? [res.headers.get("set-cookie") as string]
          : [];
    for (const raw of setCookies) {
      const pair = raw.split(";")[0]?.trim();
      if (!pair) continue;
      const eqIdx = pair.indexOf("=");
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      if (value) {
        this.cookies.set(name, value);
      } else {
        this.cookies.delete(name);
      }
    }
  }

  private buildCookieHeader(): string | undefined {
    if (this.cookies.size === 0) return undefined;
    return Array.from(this.cookies.entries())
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }

  async login(email: string, password: string): Promise<LoginResult> {
    if (password) {
      this.secrets.push(password);
    }
    const res = await this.request<LoginResult>("POST", "/api/auth/login", { email, password });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(redactSecrets(`Newsdify login failed (${res.status})`, this.secrets));
    }
    return res.data;
  }

  async request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    apiPath: string,
    body?: unknown,
  ): Promise<NewsdifyResponse<T>> {
    const url = `${this.baseUrl}${apiPath.startsWith("/") ? apiPath : `/${apiPath}`}`;
    const headers: Record<string, string> = {
      Accept: "application/json",
    };
    if (method !== "GET") {
      headers["X-Requested-With"] = "newsdify-admin";
    }
    const cookieHeader = this.buildCookieHeader();
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }
    let payload: string | undefined;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }

    const retryStatuses = new Set([429, 502, 503, 504]);
    const retryDelaysMs = [1000, 2000, 4000];
    const maxAttempts = retryDelaysMs.length + 1;

    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      let res: Response;
      try {
        res = await fetch(url, {
          method,
          headers,
          body: payload,
        });
      } catch (err) {
        lastError = err;
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt - 1]));
          continue;
        }
        throw lastError;
      }

      if (retryStatuses.has(res.status) && attempt < maxAttempts) {
        await res.text().catch(() => "");
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt - 1]));
        continue;
      }

      this.captureCookies(res);

      let data: unknown = null;
      const text = await res.text();
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }

      return { status: res.status, data: data as T };
    }

    throw lastError ?? new Error(`Request failed after ${maxAttempts} attempts`);
  }

  get<T>(apiPath: string): Promise<NewsdifyResponse<T>> {
    return this.request<T>("GET", apiPath);
  }

  post<T>(apiPath: string, body?: unknown): Promise<NewsdifyResponse<T>> {
    return this.request<T>("POST", apiPath, body);
  }

  patch<T>(apiPath: string, body?: unknown): Promise<NewsdifyResponse<T>> {
    return this.request<T>("PATCH", apiPath, body);
  }

  delete<T = unknown>(apiPath: string): Promise<NewsdifyResponse<T>> {
    return this.request<T>("DELETE", apiPath);
  }
}
