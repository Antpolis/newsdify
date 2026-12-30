import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { MAX_MEDIA_UPLOAD_BYTES, MediaError } from "../repo/media.repo.ts";
import type { AllowedMediaMimeType } from "./media.ulti.ts";

export const DEFAULT_REMOTE_MEDIA_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_REDIRECTS = 3;
export const DEFAULT_REMOTE_MEDIA_USER_AGENT = "NewsdifyMediaFetcher/1.0 (+https://newsdify.org)";

export interface ResolvedAddress {
  address: string;
  family: number;
}

export interface RemoteMediaResult {
  buffer: Buffer;
  mimeType: string;
  finalUrl: string;
}

export interface FetchRemoteMediaOptions {
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  userAgent?: string;
  lookupFn?: (hostname: string) => Promise<ResolvedAddress[]>;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number(segment));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function expandIpv6(ip: string): number[] | null {
  const clean = ip.toLowerCase().split("%")[0];
  const halves = clean.split("::");
  if (halves.length > 2) return null;

  const parsePart = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(":");
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const octets = token.split(".").map((n) => Number(n));
        if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
          return null;
        }
        groups.push((octets[0] << 8) | octets[1]);
        groups.push((octets[2] << 8) | octets[3]);
      } else {
        const val = Number.parseInt(token, 16);
        if (!Number.isInteger(val) || val < 0 || val > 0xffff) return null;
        groups.push(val);
      }
    }
    return groups;
  };

  if (halves.length === 1) {
    const groups = parsePart(halves[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parsePart(halves[0]);
  const right = parsePart(halves[1]);
  if (!left || !right || left.length + right.length >= 8) return null;
  const zeros = new Array<number>(8 - left.length - right.length).fill(0);
  return [...left, ...zeros, ...right];
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "");
  const version = isIP(ip);
  if (version === 4) {
    return isBlockedIpv4(ip);
  }
  if (version === 6) {
    const groups = expandIpv6(ip);
    if (!groups) return true;

    const allZero = groups.every((g) => g === 0);
    if (allZero) return true; // :: unspecified

    const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
    if (isLoopback) return true; // ::1 loopback

    // IPv4-mapped IPv6 (::ffff:a.b.c.d)
    const isIpv4Mapped =
      groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
    if (isIpv4Mapped) {
      const a = (groups[6] >> 8) & 0xff;
      const b = groups[6] & 0xff;
      const c = (groups[7] >> 8) & 0xff;
      const d = groups[7] & 0xff;
      return isBlockedIpv4(`${a}.${b}.${c}.${d}`);
    }

    const first = groups[0];
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 deprecated site-local
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    if (first === 0x2001 && groups[1] === 0x0db8) return true; // 2001:db8::/32 documentation
    if (
      first === 0x0064 &&
      groups[1] === 0xff9b &&
      groups.slice(2, 6).every((g) => g === 0)
    ) {
      return true; // 64:ff9b::/96 NAT64
    }

    return false;
  }
  return true;
}

export function validateRemoteMediaUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new MediaError(400, "Invalid imageURL", "INVALID_IMAGE_URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new MediaError(
      400,
      "imageURL must use http or https protocol",
      "INVALID_IMAGE_URL"
    );
  }

  if (parsed.username || parsed.password) {
    throw new MediaError(
      400,
      "imageURL must not contain embedded credentials",
      "INVALID_IMAGE_URL"
    );
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (!hostname) {
    throw new MediaError(400, "imageURL is missing a hostname", "INVALID_IMAGE_URL");
  }

  if (isIP(hostname) !== 0 && isBlockedIp(hostname)) {
    throw new MediaError(
      400,
      "imageURL resolves to a disallowed IP address",
      "INVALID_IMAGE_URL"
    );
  }

  return parsed;
}

export function normalizeContentType(headerValue: string | undefined): string {
  if (!headerValue) return "";
  return headerValue.split(";")[0].trim().toLowerCase();
}

export function sniffMediaMimeType(buffer: Buffer): AllowedMediaMimeType | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (buffer.length >= 6) {
    const sig = buffer.subarray(0, 6).toString("ascii");
    if (sig === "GIF87a" || sig === "GIF89a") return "image/gif";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf";
  }
  return null;
}

async function resolveAndValidateHost(
  hostname: string,
  lookupFn: (hostname: string) => Promise<ResolvedAddress[]>
): Promise<ResolvedAddress> {
  const cleanHost = hostname.replace(/^\[|\]$/g, "");
  const ipVersion = isIP(cleanHost);
  if (ipVersion !== 0) {
    if (isBlockedIp(cleanHost)) {
      throw new MediaError(
        400,
        "imageURL resolves to a disallowed IP address",
        "INVALID_IMAGE_URL"
      );
    }
    return { address: cleanHost, family: ipVersion };
  }

  let addresses: ResolvedAddress[];
  try {
    addresses = await lookupFn(cleanHost);
  } catch {
    throw new MediaError(502, `Failed to resolve host: ${cleanHost}`, "REMOTE_FETCH_FAILED");
  }

  if (!addresses.length) {
    throw new MediaError(502, `No DNS records found for host: ${cleanHost}`, "REMOTE_FETCH_FAILED");
  }

  for (const entry of addresses) {
    if (isBlockedIp(entry.address)) {
      throw new MediaError(
        400,
        "imageURL resolves to a disallowed IP address",
        "INVALID_IMAGE_URL"
      );
    }
  }

  return addresses[0];
}

function defaultLookup(hostname: string): Promise<ResolvedAddress[]> {
  return dnsLookup(hostname, { all: true });
}

interface SingleHopResponse {
  statusCode: number;
  location?: string;
  contentType?: string;
  buffer?: Buffer;
}

export function fetchSingleHop(
  parsedUrl: URL,
  pinned: ResolvedAddress,
  maxBytes: number,
  remainingMs: number,
  userAgent: string
): Promise<SingleHopResponse> {
  return new Promise((resolve, reject) => {
    const isHttps = parsedUrl.protocol === "https:";
    const transport = isHttps ? https : http;
    const hostname = parsedUrl.hostname.replace(/^\[|\]$/g, "");

    let settled = false;
    const fail = (err: MediaError) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = transport.request(
      {
        protocol: parsedUrl.protocol,
        hostname,
        port: parsedUrl.port ? Number(parsedUrl.port) : isHttps ? 443 : 80,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method: "GET",
        headers: {
          "User-Agent": userAgent,
          Accept: "image/*,application/pdf;q=0.8,*/*;q=0.5"
        },
        servername: isHttps && isIP(hostname) === 0 ? hostname : undefined,
        lookup: (_host, opts, cb) => {
          if (opts && typeof opts === "object" && opts.all) {
            cb(null, [{ address: pinned.address, family: pinned.family }]);
          } else {
            cb(null, pinned.address, pinned.family);
          }
        }
      },
      (res) => {
        const statusCode = res.statusCode ?? 0;

        if (REDIRECT_STATUSES.has(statusCode)) {
          const location =
            typeof res.headers.location === "string" ? res.headers.location : undefined;
          res.resume();
          if (!settled) {
            settled = true;
            resolve({ statusCode, location });
          }
          return;
        }

        const contentLengthHeader = res.headers["content-length"];
        if (typeof contentLengthHeader === "string") {
          const declaredLength = Number.parseInt(contentLengthHeader, 10);
          if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
            res.destroy();
            fail(
              new MediaError(
                413,
                `Remote media exceeds maximum size of ${maxBytes} bytes`,
                "PAYLOAD_TOO_LARGE"
              )
            );
            return;
          }
        }

        const chunks: Buffer[] = [];
        let receivedBytes = 0;

        res.on("data", (chunk: Buffer) => {
          receivedBytes += chunk.length;
          if (receivedBytes > maxBytes) {
            res.destroy();
            fail(
              new MediaError(
                413,
                `Remote media exceeds maximum size of ${maxBytes} bytes`,
                "PAYLOAD_TOO_LARGE"
              )
            );
            return;
          }
          chunks.push(chunk);
        });

        res.on("end", () => {
          if (!settled) {
            settled = true;
            resolve({
              statusCode,
              contentType:
                typeof res.headers["content-type"] === "string"
                  ? res.headers["content-type"]
                  : undefined,
              buffer: Buffer.concat(chunks, receivedBytes)
            });
          }
        });

        res.on("error", (err) => {
          fail(new MediaError(502, `Remote fetch failed: ${err.message}`, "REMOTE_FETCH_FAILED"));
        });
      }
    );

    const timer = setTimeout(() => {
      req.destroy();
      fail(new MediaError(502, "Remote media request timed out", "REMOTE_FETCH_FAILED"));
    }, Math.max(1, remainingMs));

    req.on("close", () => clearTimeout(timer));
    req.on("error", (err) => {
      fail(new MediaError(502, `Remote fetch failed: ${err.message}`, "REMOTE_FETCH_FAILED"));
    });

    req.end();
  });
}

export async function fetchRemoteMedia(
  rawUrl: string,
  options: FetchRemoteMediaOptions = {}
): Promise<RemoteMediaResult> {
  const maxBytes = options.maxBytes ?? MAX_MEDIA_UPLOAD_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_REMOTE_MEDIA_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const userAgent = options.userAgent ?? DEFAULT_REMOTE_MEDIA_USER_AGENT;
  const lookupFn = options.lookupFn ?? defaultLookup;

  const deadline = Date.now() + timeoutMs;
  let currentUrl = rawUrl.trim();
  let redirects = 0;

  while (true) {
    const parsedUrl = validateRemoteMediaUrl(currentUrl);
    const pinned = await resolveAndValidateHost(parsedUrl.hostname, lookupFn);

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new MediaError(502, "Remote media request timed out", "REMOTE_FETCH_FAILED");
    }

    const res = await fetchSingleHop(parsedUrl, pinned, maxBytes, remainingMs, userAgent);

    if (REDIRECT_STATUSES.has(res.statusCode)) {
      if (!res.location) {
        throw new MediaError(
          502,
          "Remote server returned a redirect without a Location header",
          "REMOTE_FETCH_FAILED"
        );
      }
      redirects += 1;
      if (redirects > maxRedirects) {
        throw new MediaError(
          502,
          `Too many redirects (exceeded maximum of ${maxRedirects})`,
          "REMOTE_FETCH_FAILED"
        );
      }
      try {
        currentUrl = new URL(res.location, parsedUrl).toString();
      } catch {
        throw new MediaError(400, "Invalid redirect URL", "INVALID_IMAGE_URL");
      }
      continue;
    }

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new MediaError(
        502,
        `Remote server responded with HTTP ${res.statusCode}`,
        "REMOTE_FETCH_FAILED"
      );
    }

    const buffer = res.buffer ?? Buffer.alloc(0);
    let mimeType = normalizeContentType(res.contentType);
    if (!mimeType || mimeType === "application/octet-stream") {
      const sniffed = sniffMediaMimeType(buffer);
      if (sniffed) {
        mimeType = sniffed;
      }
    }

    return {
      buffer,
      mimeType,
      finalUrl: parsedUrl.toString()
    };
  }
}
