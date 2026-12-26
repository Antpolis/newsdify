/**
 * Captures sensitive environment variables into a private read-only map
 * and strips them from process.env before any plugin code is imported.
 */
export function captureAndStripSecrets(
  prefix = "NEWSDIFY_SECRET_"
): ReadonlyMap<string, string> {
  const secrets = new Map<string, string>();
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith(prefix) && value !== undefined) {
      secrets.set(key, value);
      delete process.env[key];
    }
  }
  return secrets;
}
