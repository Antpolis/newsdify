import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { MediaError } from "../src/repo/media.repo.ts";
import {
  fetchRemoteMedia,
  fetchSingleHop,
  isBlockedIp,
  normalizeContentType,
  sniffMediaMimeType,
  validateRemoteMediaUrl
} from "../src/ulti/remote-media.ulti.ts";

const PNG_1X1 = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF_HEADER = Buffer.from("GIF89a\x01\x00\x01\x00", "binary");
const WEBP_HEADER = Buffer.from("RIFF\x24\x00\x00\x00WEBPVP8 ", "ascii");
const PDF_HEADER = Buffer.from("%PDF-1.4\n", "ascii");

describe("remote-media.ulti", () => {
  describe("isBlockedIp", () => {
    it("blocks private, loopback, link-local, CGNAT, unspecified, and multicast IPv4", () => {
      const blocked = [
        "0.0.0.0",
        "0.1.2.3",
        "10.0.0.1",
        "10.255.255.255",
        "100.64.0.1",
        "100.127.255.254",
        "127.0.0.1",
        "127.255.255.255",
        "169.254.169.254",
        "172.16.0.1",
        "172.31.255.255",
        "192.0.0.1",
        "192.0.2.1",
        "192.168.0.1",
        "192.168.1.100",
        "198.18.0.1",
        "198.51.100.1",
        "203.0.113.1",
        "224.0.0.1",
        "240.0.0.1",
        "255.255.255.255"
      ];
      for (const ip of blocked) {
        assert.equal(isBlockedIp(ip), true, `Expected IPv4 ${ip} to be blocked`);
      }
    });

    it("allows public IPv4 addresses", () => {
      const allowed = ["1.1.1.1", "8.8.8.8", "93.184.216.34", "172.32.0.1", "100.128.0.1"];
      for (const ip of allowed) {
        assert.equal(isBlockedIp(ip), false, `Expected IPv4 ${ip} to be allowed`);
      }
    });

    it("blocks loopback, unspecified, ULA, link-local, multicast, and IPv4-mapped private IPv6", () => {
      const blocked = [
        "::",
        "::1",
        "fc00::1",
        "fd12:3456:789a::1",
        "fe80::1",
        "fec0::1",
        "ff02::1",
        "2001:db8::1",
        "64:ff9b::1",
        "::ffff:127.0.0.1",
        "::ffff:10.0.0.1",
        "::ffff:169.254.169.254",
        "::ffff:192.168.1.1",
        "0:0:0:0:0:ffff:7f00:1"
      ];
      for (const ip of blocked) {
        assert.equal(isBlockedIp(ip), true, `Expected IPv6 ${ip} to be blocked`);
      }
    });

    it("allows public IPv6 and IPv4-mapped public IPv6", () => {
      const allowed = [
        "2606:2800:220:1:248:1893:25c8:1946",
        "2001:4860:4860::8888",
        "::ffff:93.184.216.34"
      ];
      for (const ip of allowed) {
        assert.equal(isBlockedIp(ip), false, `Expected IPv6 ${ip} to be allowed`);
      }
    });

    it("blocks malformed IP strings", () => {
      assert.equal(isBlockedIp("not-an-ip"), true);
      assert.equal(isBlockedIp(""), true);
    });
  });

  describe("validateRemoteMediaUrl", () => {
    it("allows valid http and https URLs", () => {
      assert.equal(validateRemoteMediaUrl("https://example.com/a.png").hostname, "example.com");
      assert.equal(validateRemoteMediaUrl("http://example.com/a.png").protocol, "http:");
    });

    it("rejects malformed URLs", () => {
      assert.throws(
        () => validateRemoteMediaUrl("not-a-url"),
        (err: unknown) => err instanceof MediaError && err.status === 400 && err.code === "INVALID_IMAGE_URL"
      );
    });

    it("rejects non-http(s) schemes", () => {
      for (const url of ["file:///etc/passwd", "data:image/png;base64,AAAA", "ftp://example.com/a.png", "gopher://example.com/1"]) {
        assert.throws(
          () => validateRemoteMediaUrl(url),
          (err: unknown) => err instanceof MediaError && err.status === 400 && err.code === "INVALID_IMAGE_URL",
          `Expected ${url} to be rejected`
        );
      }
    });

    it("rejects URLs with embedded credentials", () => {
      assert.throws(
        () => validateRemoteMediaUrl("https://user:pass@example.com/a.png"),
        (err: unknown) => err instanceof MediaError && err.status === 400 && err.code === "INVALID_IMAGE_URL"
      );
    });

    it("rejects literal private/loopback/metadata IP URLs", () => {
      for (const url of [
        "http://127.0.0.1/image.png",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]/image.png",
        "http://[::ffff:127.0.0.1]/image.png"
      ]) {
        assert.throws(
          () => validateRemoteMediaUrl(url),
          (err: unknown) => err instanceof MediaError && err.status === 400 && err.code === "INVALID_IMAGE_URL",
          `Expected ${url} to be rejected`
        );
      }
    });
  });

  describe("normalizeContentType & sniffMediaMimeType", () => {
    it("strips parameters and lowercases Content-Type", () => {
      assert.equal(normalizeContentType("Image/PNG; charset=utf-8"), "image/png");
      assert.equal(normalizeContentType("  application/octet-stream  "), "application/octet-stream");
      assert.equal(normalizeContentType(undefined), "");
    });

    it("sniffs supported media MIME types from magic bytes", () => {
      assert.equal(sniffMediaMimeType(PNG_1X1), "image/png");
      assert.equal(sniffMediaMimeType(JPEG_HEADER), "image/jpeg");
      assert.equal(sniffMediaMimeType(GIF_HEADER), "image/gif");
      assert.equal(sniffMediaMimeType(WEBP_HEADER), "image/webp");
      assert.equal(sniffMediaMimeType(PDF_HEADER), "application/pdf");
      assert.equal(sniffMediaMimeType(Buffer.from("plain text")), null);
    });
  });

  describe("fetchRemoteMedia SSRF DNS guards", () => {
    it("rejects hostnames that resolve to a blocked IP", async () => {
      await assert.rejects(
        () =>
          fetchRemoteMedia("https://evil.example/img.png", {
            lookupFn: async () => [{ address: "127.0.0.1", family: 4 }]
          }),
        (err: unknown) => err instanceof MediaError && err.status === 400 && err.code === "INVALID_IMAGE_URL"
      );
    });

    it("rejects hostnames if any resolved record is blocked", async () => {
      await assert.rejects(
        () =>
          fetchRemoteMedia("https://mixed.example/img.png", {
            lookupFn: async () => [
              { address: "93.184.216.34", family: 4 },
              { address: "10.0.0.5", family: 4 }
            ]
          }),
        (err: unknown) => err instanceof MediaError && err.status === 400 && err.code === "INVALID_IMAGE_URL"
      );
    });

    it("returns 502 REMOTE_FETCH_FAILED when DNS resolution fails", async () => {
      await assert.rejects(
        () =>
          fetchRemoteMedia("https://missing.example/img.png", {
            lookupFn: async () => {
              throw new Error("ENOTFOUND");
            }
          }),
        (err: unknown) => err instanceof MediaError && err.status === 502 && err.code === "REMOTE_FETCH_FAILED"
      );
    });
  });

  describe("fetchSingleHop pinned lookup", () => {
    it("supports Node custom lookup with { all: true }", async () => {
      const server = http.createServer((_req, res) => {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(PNG_1X1);
      });

      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      try {
        const { port } = server.address() as AddressInfo;
        const result = await fetchSingleHop(
          new URL(`http://pinned.local:${port}/image.png`),
          { address: "127.0.0.1", family: 4 },
          1024 * 1024,
          5_000,
          "NewsdifyTest/1.0"
        );
        assert.equal(result.statusCode, 200);
        assert.equal(result.contentType, "image/png");
        assert.deepEqual(result.buffer, PNG_1X1);
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        );
      }
    });
  });
});
