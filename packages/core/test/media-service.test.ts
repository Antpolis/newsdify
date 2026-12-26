import assert from "node:assert/strict";
import { describe, it } from "node:test";
import path from "node:path";
import os from "node:os";
import {
  MAX_MEDIA_UPLOAD_BYTES,
  MediaError,
  resolveSafeUploadPath,
  validateUploadInput,
  generateUploadRelativePath
} from "../src/admin/media-service.js";

const PNG_1X1 = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

describe("media-service utilities", () => {
  it("generates YYYY/MM/<uuid>.<ext> relative paths", () => {
    const rel = generateUploadRelativePath("png", new Date("2026-04-09T12:00:00Z"));
    assert.match(rel, /^2026\/04\/[0-9a-f-]{36}\.png$/);
  });

  it("allows safe relative paths inside uploadsDir", () => {
    const base = path.join(os.tmpdir(), "newsdify-uploads-test");
    const resolved = resolveSafeUploadPath(base, "2026/04/abc.png");
    assert.equal(resolved, path.resolve(base, "2026/04/abc.png"));
  });

  it("rejects path traversal attempts outside uploadsDir", () => {
    const base = path.join(os.tmpdir(), "newsdify-uploads-test");
    assert.throws(() => resolveSafeUploadPath(base, "../secret.txt"), (err) => {
      return err instanceof MediaError && err.status === 400;
    });
    assert.throws(() => resolveSafeUploadPath(base, "../../etc/passwd"), (err) => {
      return err instanceof MediaError && err.status === 400;
    });
    assert.throws(() => resolveSafeUploadPath(base, "/etc/passwd"), (err) => {
      return err instanceof MediaError && err.status === 400;
    });
  });

  it("rejects files exceeding 10 MB with 413", () => {
    const oversized = Buffer.alloc(MAX_MEDIA_UPLOAD_BYTES + 1);
    assert.throws(() => validateUploadInput(oversized, "image/png"), (err) => {
      return err instanceof MediaError && err.status === 413 && err.code === "PAYLOAD_TOO_LARGE";
    });
  });

  it("rejects image/svg+xml with 415", () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    assert.throws(() => validateUploadInput(svg, "image/svg+xml"), (err) => {
      return err instanceof MediaError && err.status === 415 && err.code === "UNSUPPORTED_MEDIA_TYPE";
    });
  });

  it("rejects spoofed MIME / magic-byte mismatch with 415", () => {
    const notPng = Buffer.from("<html><script>alert(1)</script></html>");
    assert.throws(() => validateUploadInput(notPng, "image/png"), (err) => {
      return err instanceof MediaError && err.status === 415 && err.code === "UNSUPPORTED_MEDIA_TYPE";
    });
  });

  it("accepts valid PNG and extracts dimensions", () => {
    const result = validateUploadInput(PNG_1X1, "image/png");
    assert.equal(result.mimeType, "image/png");
    assert.equal(result.extension, "png");
    assert.deepEqual(result.dimensions, { width: 1, height: 1 });
  });
});
