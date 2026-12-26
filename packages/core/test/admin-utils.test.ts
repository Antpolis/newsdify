import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword,
  verifyPassword,
  hashSessionToken,
  generateSessionToken,
  parseCookies,
  slugify,
  renderMarkdownToHtml,
  sanitizeHtml,
  stripHtmlToText,
  renderContentBody,
  validateMediaFile,
  parseImageDimensions
} from "../src/admin/index.js";

describe("crypto and cookie helpers", () => {
  it("hashes and verifies passwords with scrypt$<saltHex>$<derivedHex>", async () => {
    const hash = await hashPassword("correct-horse-battery-staple");
    assert.match(hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);

    const valid = await verifyPassword("correct-horse-battery-staple", hash);
    assert.equal(valid, true);

    const invalid = await verifyPassword("wrong-password", hash);
    assert.equal(invalid, false);
  });

  it("returns false for malformed password hashes", async () => {
    assert.equal(await verifyPassword("secret", "not-a-valid-hash"), false);
    assert.equal(await verifyPassword("secret", "bcrypt$abc$def"), false);
  });

  it("generates random hex session tokens and sha256 hashes them deterministically", () => {
    const token = generateSessionToken();
    assert.match(token, /^[0-9a-f]{64}$/);
    const hash1 = hashSessionToken(token);
    const hash2 = hashSessionToken(token);
    assert.match(hash1, /^[0-9a-f]{64}$/);
    assert.equal(hash1, hash2);
    assert.notEqual(hash1, token);
  });

  it("parses Cookie headers cleanly", () => {
    assert.deepEqual(parseCookies(undefined), {});
    assert.deepEqual(parseCookies(""), {});
    assert.deepEqual(
      parseCookies("newsdify_session=abc123; theme=light; note=a%20b%3Dc"),
      {
        newsdify_session: "abc123",
        theme: "light",
        note: "a b=c"
      }
    );
  });
});

describe("content format, slugify, and HTML sanitizer", () => {
  it("slugifies titles safely", () => {
    assert.equal(slugify("Hello, World!"), "hello-world");
    assert.equal(slugify("  Café & Bistro 2026  "), "cafe-bistro-2026");
    assert.equal(slugify("Multiple---Spaces   Here"), "multiple-spaces-here");
    assert.equal(slugify("!!!"), "");
  });

  it("renders Markdown to HTML and strips XSS vectors", () => {
    const md = [
      "# Heading",
      "",
      "Paragraph with **bold**, *italic*, `code`, and [safe](https://example.com).",
      "",
      "[bad](javascript:alert(1)) [data](data:text/html,<script>alert(1)</script>)",
      "",
      '<script>alert("xss")</script>',
      '<iframe src="https://evil.test"></iframe>',
      '<img src="https://example.com/a.png" onerror="alert(1)" alt="ok">'
    ].join("\n");

    const html = renderMarkdownToHtml(md);
    assert.match(html, /<h1>Heading<\/h1>/);
    assert.match(html, /<strong>bold<\/strong>/);
    assert.match(html, /<em>italic<\/em>/);
    assert.match(html, /<code>code<\/code>/);
    assert.match(html, /href="https:\/\/example\.com"/);
    assert.doesNotMatch(html, /<script/i);
    assert.doesNotMatch(html, /<iframe/i);
    assert.doesNotMatch(html, /onerror/i);
    assert.doesNotMatch(html, /javascript:/i);
    assert.doesNotMatch(html, /data:text\/html/i);
  });

  it("strips dangerous tags and event attributes directly in sanitizeHtml", () => {
    const dirty =
      '<div onclick="evil()"><object></object><embed src="x"><style>body{}</style><p>Safe</p></div>';
    const clean = sanitizeHtml(dirty);
    assert.doesNotMatch(clean, /onclick/i);
    assert.doesNotMatch(clean, /<object/i);
    assert.doesNotMatch(clean, /<embed/i);
    assert.doesNotMatch(clean, /<style/i);
    assert.match(clean, /<p>Safe<\/p>/);
  });

  it("renders plain text safely by escaping HTML and wrapping paragraphs", () => {
    const html = renderContentBody("Hello <b>world</b>\n\nSecond line", "text");
    assert.equal(html, "<p>Hello &lt;b&gt;world&lt;/b&gt;</p>\n<p>Second line</p>");
  });

  it("sanitizes raw HTML format while preserving rich formatting and extracting plain text", () => {
    const raw =
      '<h2>Heading</h2><p>Hello <strong>world</strong> <a href="https://example.com" onclick="evil()">link</a></p><script>alert(1)</script><img src="/uploads/a.png" onerror="x()" alt="Pic">';
    const clean = renderContentBody(raw, "html");
    assert.match(clean, /<h2>Heading<\/h2>/);
    assert.match(clean, /<strong>world<\/strong>/);
    assert.match(clean, /<a href="https:\/\/example\.com">link<\/a>/);
    assert.match(clean, /<img src="\/uploads\/a\.png" alt="Pic">/);
    assert.doesNotMatch(clean, /<script/i);
    assert.doesNotMatch(clean, /onclick/i);
    assert.doesNotMatch(clean, /onerror/i);

    const plain = stripHtmlToText(clean);
    assert.equal(plain, "Heading\nHello world link");
  });
});

describe("media magic-byte validation and pure-TS image dimensions", () => {
  const pngHeader = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // signature
    0x00, 0x00, 0x00, 0x0d, // length
    0x49, 0x48, 0x44, 0x52, // IHDR
    0x00, 0x00, 0x03, 0x20, // width 800
    0x00, 0x00, 0x02, 0x58, // height 600
    0x08, 0x06, 0x00, 0x00, 0x00
  ]);

  const gifHeader = Buffer.from([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
    0x40, 0x01, // width 320 LE
    0xf0, 0x00  // height 240 LE
  ]);

  const jpegHeader = Buffer.from([
    0xff, 0xd8, // SOI
    0xff, 0xc0, // SOF0
    0x00, 0x11, // length
    0x08,       // precision
    0x01, 0xe0, // height 480 BE
    0x02, 0x80, // width 640 BE
    0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01
  ]);

  const webpVp8xHeader = Buffer.from([
    0x52, 0x49, 0x46, 0x46, // RIFF
    0x24, 0x00, 0x00, 0x00, // file size
    0x57, 0x45, 0x42, 0x50, // WEBP
    0x56, 0x50, 0x38, 0x58, // VP8X
    0x0a, 0x00, 0x00, 0x00, // chunk size
    0x00, 0x00, 0x00, 0x00, // flags
    0xff, 0x03, 0x00,       // width - 1 = 1023 -> 1024
    0xff, 0x01, 0x00        // height - 1 = 511 -> 512
  ]);

  const pdfHeader = Buffer.from("%PDF-1.7\n");

  it("extracts dimensions from PNG, GIF, JPEG, and WebP headers", () => {
    assert.deepEqual(parseImageDimensions(pngHeader, "image/png"), { width: 800, height: 600 });
    assert.deepEqual(parseImageDimensions(gifHeader, "image/gif"), { width: 320, height: 240 });
    assert.deepEqual(parseImageDimensions(jpegHeader, "image/jpeg"), { width: 640, height: 480 });
    assert.deepEqual(parseImageDimensions(webpVp8xHeader, "image/webp"), {
      width: 1024,
      height: 512
    });
    assert.deepEqual(parseImageDimensions(pdfHeader, "application/pdf"), {
      width: null,
      height: null
    });
  });

  it("accepts valid files matching MIME and magic bytes", () => {
    const pngRes = validateMediaFile(pngHeader, "image/png");
    assert.equal(pngRes.ok, true);
    assert.equal(pngRes.extension, "png");
    assert.deepEqual(pngRes.dimensions, { width: 800, height: 600 });

    const pdfRes = validateMediaFile(pdfHeader, "application/pdf");
    assert.equal(pdfRes.ok, true);
    assert.equal(pdfRes.extension, "pdf");
    assert.deepEqual(pdfRes.dimensions, { width: null, height: null });
  });

  it("rejects image/svg+xml and spoofed MIME types", () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    assert.equal(validateMediaFile(svg, "image/svg+xml").ok, false);
    assert.equal(validateMediaFile(svg, "image/png").ok, false);
    assert.equal(validateMediaFile(pdfHeader, "image/jpeg").ok, false);
  });
});
