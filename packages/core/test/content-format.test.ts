import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizeHtml } from "../src/admin/content-format.ts";

describe("sanitizeHtml", () => {
  describe("safe editorial HTML preservation", () => {
    it("preserves headings, paragraphs, inline formatting, and line breaks", () => {
      const input =
        "<h1>Title</h1><h2>Sub</h2><p>Hello <strong>bold</strong> <em>italic</em> <u>u</u> <s>s</s><br /></p><hr />";
      const output = sanitizeHtml(input);
      assert.ok(output.includes("<h1>Title</h1>"));
      assert.ok(output.includes("<h2>Sub</h2>"));
      assert.ok(output.includes("<strong>bold</strong>"));
      assert.ok(output.includes("<em>italic</em>"));
      assert.ok(output.includes("<u>u</u>"));
      assert.ok(output.includes("<s>s</s>"));
      assert.ok(output.includes("<br />"));
      assert.ok(output.includes("<hr />"));
    });

    it("preserves lists, blockquotes, code blocks, figures, and tables", () => {
      const input = [
        "<blockquote>Quote</blockquote>",
        "<ul><li>One</li><li>Two</li></ul>",
        "<ol><li>First</li></ol>",
        "<pre><code>const x = 1;</code></pre>",
        '<figure><img src="/uploads/photo.jpg" alt="Photo" width="800" height="600" /><figcaption>Caption</figcaption></figure>',
        "<table><thead><tr><th>Name</th></tr></thead><tbody><tr><td>Value</td></tr></tbody></table>"
      ].join("");

      const output = sanitizeHtml(input);
      assert.ok(output.includes("<blockquote>Quote</blockquote>"));
      assert.ok(output.includes("<ul><li>One</li><li>Two</li></ul>"));
      assert.ok(output.includes("<ol><li>First</li></ol>"));
      assert.ok(output.includes("<pre><code>const x = 1;</code></pre>"));
      assert.ok(output.includes('<img src="/uploads/photo.jpg" alt="Photo" width="800" height="600" />'));
      assert.ok(output.includes("<figcaption>Caption</figcaption>"));
      assert.ok(output.includes("<table><thead><tr><th>Name</th></tr></thead><tbody><tr><td>Value</td></tr></tbody></table>"));
    });

    it("preserves safe link schemes (http, https, mailto, relative)", () => {
      const input = [
        '<a href="https://example.com" title="Ex" target="_blank" rel="noopener">HTTPS</a>',
        '<a href="http://example.org">HTTP</a>',
        '<a href="mailto:test@example.com">Mail</a>',
        '<a href="/article/hello">Relative</a>'
      ].join(" ");

      const output = sanitizeHtml(input);
      assert.ok(output.includes('<a href="https://example.com" title="Ex" target="_blank" rel="noopener">HTTPS</a>'));
      assert.ok(output.includes('<a href="http://example.org">HTTP</a>'));
      assert.ok(output.includes('<a href="mailto:test@example.com">Mail</a>'));
      assert.ok(output.includes('<a href="/article/hello">Relative</a>'));
    });
  });

  describe("XSS bypass vectors", () => {
    it("1. strips <script> tags and their content", () => {
      const output = sanitizeHtml('<p>Safe</p><script>alert("xss")</script>');
      assert.equal(output, "<p>Safe</p>");
    });

    it("2. strips malformed attribute event handlers (<img/onerror=alert(1) src=x>)", () => {
      const output = sanitizeHtml("<img/onerror=alert(1) src=x>");
      assert.ok(!output.includes("onerror"));
      assert.ok(!output.includes("alert"));
    });

    it("3. strips entity-encoded javascript: hrefs", () => {
      const output = sanitizeHtml('<a href="&#106;avascript:alert(1)">Click</a>');
      assert.ok(!output.includes("javascript:"));
      assert.ok(!output.includes("href="));
      assert.equal(output, "<a>Click</a>");
    });

    it("4. strips <svg onload=alert(1)>", () => {
      const output = sanitizeHtml('<p>Ok</p><svg onload=alert(1)><script>alert(2)</script></svg>');
      assert.equal(output, "<p>Ok</p>");
    });

    it("5. strips data:text/html URIs in href and src", () => {
      const output = sanitizeHtml(
        '<a href="data:text/html,<script>alert(1)</script>">Bad</a><img src="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">'
      );
      assert.ok(!output.includes("data:"));
      assert.ok(!output.includes("href="));
      assert.ok(!output.includes("src="));
    });

    it("6. strips <iframe>, <object>, and <embed> tags", () => {
      const output = sanitizeHtml(
        '<p>Text</p><iframe src="https://evil.example"></iframe><object data="evil.swf"></object><embed src="evil.swf">'
      );
      assert.equal(output, "<p>Text</p>");
    });

    it("7. strips <style> and <math> tags with their content", () => {
      const output = sanitizeHtml(
        "<p>Hi</p><style>body{display:none}</style><math><mtext>x</mtext></math>"
      );
      assert.equal(output, "<p>Hi</p>");
    });

    it("8. strips inline event handlers on allowed tags", () => {
      const output = sanitizeHtml(
        '<a href="https://example.com" onclick="alert(1)" onmouseover="alert(2)">Link</a>'
      );
      assert.equal(output, '<a href="https://example.com">Link</a>');
    });

    it("9. strips protocol-relative URLs and vbscript: URIs", () => {
      const output = sanitizeHtml(
        '<a href="//evil.example/x">ProtoRel</a><a href="vbscript:msgbox(1)">VBS</a>'
      );
      assert.ok(!output.includes("href="));
      assert.equal(output, "<a>ProtoRel</a><a>VBS</a>");
    });
  });
});
