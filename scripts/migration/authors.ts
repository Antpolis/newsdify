import crypto from "node:crypto";
import { appendManifestEntry } from "./manifest.ts";

export interface WpAuthor {
  id: number;
  name?: string;
  slug?: string;
  email?: string;
  link?: string;
}

export interface NewsdifyUser {
  id: string;
  email: string;
  name?: string;
  role?: string;
}

export interface AuthorWpClient {
  getAll<T>(endpoint: string, query?: Record<string, string | number | undefined>): Promise<T[]>;
}

export interface AuthorNewsdifyClient {
  get<T>(apiPath: string): Promise<{ status: number; data: T }>;
  post<T>(apiPath: string, body?: unknown): Promise<{ status: number; data: T }>;
}

export interface AuthorMigrationOptions {
  manifestPath: string;
  emailDomain?: string;
}

export interface AuthorMigrationResult {
  idMap: Map<number, string>;
  created: number;
  reused: number;
}

export function resolveAuthorEmail(author: WpAuthor, emailDomain = "relak.la"): string {
  const rawEmail = author.email?.trim().toLowerCase();
  if (rawEmail) {
    return rawEmail;
  }
  const slug = (author.slug ?? "").trim().toLowerCase();
  const localPart = slug || `author-${author.id}`;
  return `${localPart}@${emailDomain}`;
}

export async function migrateAuthors(
  wp: AuthorWpClient,
  newsdify: AuthorNewsdifyClient,
  options: AuthorMigrationOptions,
): Promise<AuthorMigrationResult> {
  const wpAuthors = await wp.getAll<WpAuthor>("users");
  const existingRes = await newsdify.get<{ users?: NewsdifyUser[] }>("/api/admin/users");
  if (existingRes.status < 200 || existingRes.status >= 300) {
    throw new Error(`Failed to list Newsdify users (${existingRes.status})`);
  }

  const existingByEmail = new Map<string, NewsdifyUser>();
  for (const user of existingRes.data?.users ?? []) {
    if (user.email) {
      existingByEmail.set(user.email.trim().toLowerCase(), user);
    }
  }

  const idMap = new Map<number, string>();
  let created = 0;
  let reused = 0;

  for (const author of wpAuthors) {
    const email = resolveAuthorEmail(author, options.emailDomain);
    const slug = (author.slug ?? "").trim() || `author-${author.id}`;
    const url = author.link ?? "";

    const existing = existingByEmail.get(email);
    if (existing) {
      idMap.set(author.id, existing.id);
      reused += 1;
      appendManifestEntry(options.manifestPath, {
        timestamp: new Date().toISOString(),
        entityType: "user",
        action: "reused",
        wpId: author.id,
        newsdifyId: existing.id,
        slug,
        url,
      });
      continue;
    }

    const password = crypto.randomBytes(32).toString("hex");
    const name = author.name?.trim() || slug;
    const createRes = await newsdify.post<NewsdifyUser>("/api/admin/users", {
      email,
      name,
      role: "editor",
      password,
    });
    if (createRes.status < 200 || createRes.status >= 300 || !createRes.data?.id) {
      throw new Error(`Failed to create Newsdify user for WP author ${author.id} (${createRes.status})`);
    }

    const createdUser = createRes.data;
    existingByEmail.set(email, createdUser);
    idMap.set(author.id, createdUser.id);
    created += 1;
    appendManifestEntry(options.manifestPath, {
      timestamp: new Date().toISOString(),
      entityType: "user",
      action: "created",
      wpId: author.id,
      newsdifyId: createdUser.id,
      slug,
      url,
    });
  }

  return { idMap, created, reused };
}
