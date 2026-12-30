import fs from "node:fs";
import path from "node:path";

export interface MigrationEnv {
  wpBaseUrl: string;
  wpUsername: string;
  wpPassword: string;
  newsdifyBaseUrl: string;
  newsdifyEmail: string;
  newsdifyPassword: string;
  secrets: string[];
}

export function parseEnvFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

export function redactSecrets(text: string, secrets: string[] = []): string {
  let out = text;
  for (const secret of secrets) {
    if (secret && secret.length > 0) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  out = out.replace(/(Authorization:\s*)(?:Basic|Bearer)\s+[^\s,;]+/gi, "$1[REDACTED]");
  out = out.replace(/(Cookie:\s*)[^\r\n]+/gi, "$1[REDACTED]");
  out = out.replace(/(Set-Cookie:\s*)[^\r\n]+/gi, "$1[REDACTED]");
  out = out.replace(/((?:password|newsdify_password|secret|token)=)[^\s&;]+/gi, "$1[REDACTED]");
  return out;
}

export function loadMigrationEnv(envFilePath = path.resolve(process.cwd(), ".migration.env")): MigrationEnv {
  const fileValues = fs.existsSync(envFilePath)
    ? parseEnvFile(fs.readFileSync(envFilePath, "utf8"))
    : {};

  const get = (key: string, fallback = ""): string =>
    process.env[key] ?? fileValues[key] ?? fallback;

  const wpBaseUrl = get("WP_BASE_URL", "https://relak.la").replace(/\/+$/, "");
  const wpUsername = get("USERNAME");
  const wpPassword = get("PASSWORD");
  const newsdifyBaseUrl = get("NEWSDIFY_BASE_URL", "http://localhost:3000").replace(/\/+$/, "");
  const newsdifyEmail = get("NEWSDIFY_EMAIL");
  const newsdifyPassword = get("NEWSDIFY_PASSWORD");

  const secrets = [wpPassword, newsdifyPassword].filter((s) => s.length > 0);

  return {
    wpBaseUrl,
    wpUsername,
    wpPassword,
    newsdifyBaseUrl,
    newsdifyEmail,
    newsdifyPassword,
    secrets,
  };
}
