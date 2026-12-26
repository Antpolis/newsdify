export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith("/") || trimmed.startsWith("#")) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:")) {
    return false;
  }
  return lower.startsWith("http://") || lower.startsWith("https://") || lower.startsWith("mailto:");
}

export function sanitizeHtml(html: string): string {
  let clean = html;

  // Remove dangerous elements along with their content.
  clean = clean.replace(
    /<\s*(script|iframe|object|embed|style|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ""
  );
  // Remove self-closing or unclosed dangerous tags.
  clean = clean.replace(/<\s*\/?\s*(script|iframe|object|embed|style|svg|math)[^>]*\/?\s*>/gi, "");

  // Strip inline event handler attributes (on*).
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  // Strip unsafe href/src URLs.
  clean = clean.replace(
    /\s+(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_match, attr: string, doubleVal?: string, singleVal?: string, bareVal?: string) => {
      const value = doubleVal ?? singleVal ?? bareVal ?? "";
      if (!isSafeUrl(value)) {
        return "";
      }
      return ` ${attr}="${escapeHtml(value)}"`;
    }
  );

  return clean.trim();
}

function renderInlineMarkdown(line: string): string {
  // Sanitize inline HTML first by stripping dangerous tags/attrs, while keeping safe text.
  let out = line;
  // Links: [label](url)
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    if (!isSafeUrl(url)) {
      return escapeHtml(label);
    }
    return `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
  });
  // Inline code
  out = out.replace(/`([^`]+)`/g, (_m, code: string) => `<code>${escapeHtml(code)}</code>`);
  // Bold & italic
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return out;
}

export function renderMarkdownToHtml(markdown: string): string {
  const blocks = markdown
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  const rendered = blocks.map((block) => {
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(block);
    if (headingMatch) {
      const level = headingMatch[1].length;
      return `<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`;
    }

    if (block.startsWith("<")) {
      return block;
    }

    return `<p>${renderInlineMarkdown(block).replace(/\n/g, "<br>")}</p>`;
  });

  return sanitizeHtml(rendered.join("\n"));
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|h[1-6]|li|blockquote|pre|tr)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function renderContentBody(
  bodyText: string,
  format: "markdown" | "text" | "html" = "markdown"
): string {
  if (format === "html") {
    return sanitizeHtml(bodyText);
  }

  if (format === "text") {
    const paragraphs = bodyText
      .replace(/\r\n/g, "\n")
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`);
    return paragraphs.join("\n");
  }

  return renderMarkdownToHtml(bodyText);
}
