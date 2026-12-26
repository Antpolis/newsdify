const BLOCKED_PROTOCOLS = ["javascript:", "data:", "vbscript:"];

/**
 * Validates a URL for safe use in anchor href attributes.
 * Blocks javascript:, data:, and vbscript: URLs even with leading whitespace,
 * mixed casing, or embedded ASCII control characters.
 */
export function sanitizeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return "#";
  }

  // Remove ASCII control characters and whitespace when checking the protocol scheme
  const normalized = trimmed.replace(/[\u0000-\u0020\u007f]+/g, "").toLowerCase();
  for (const protocol of BLOCKED_PROTOCOLS) {
    if (normalized.startsWith(protocol)) {
      return "#";
    }
  }

  return trimmed;
}
