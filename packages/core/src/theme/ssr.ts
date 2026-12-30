import { createSSRApp, h, type Component } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  NEWSDIFY_HEAD_COLLECTOR,
  NEWSDIFY_UI_CONTEXT,
  type HeadCollector,
  type HeadTag,
  type HeadTagPosition,
  type UiContext,
  type UiSeoMeta
} from "../interfaces/index.js";
import { matchTemplateName, type TemplateHierarchyFilter } from "./hierarchy.js";

export interface CompiledThemeModule {
  layout?: Component;
  setup?: (ctx: unknown) => void | Promise<void>;
  templates: Record<string, Component>;
}

export interface ThemeSeoMetadata {
  title?: string;
  description?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogUrl?: string;
  ogType?: string;
}

export interface RenderThemePageResult {
  statusCode: number;
  html: string;
  templateName: string | null;
  error?: unknown;
}

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

function renderSlotTags(entries: string[]): string {
  return entries.map((html) => `  ${html}`).join("\n");
}

function buildJsonLd(ctx: UiContext): Record<string, unknown> | null {
  const canonicalUrl = ctx.seo?.canonicalUrl ?? ctx.canonicalUrl;

  if (ctx.kind === "content" && ctx.type === "home") {
    return {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: ctx.site.name,
      ...(ctx.site.description ? { description: ctx.site.description } : {}),
      ...(canonicalUrl ? { url: canonicalUrl } : {})
    };
  }

  if (ctx.kind === "content" && ctx.type === "article" && ctx.data) {
    const publishedAt = (ctx.data as { publishedAt?: Date | string | null; published_at?: Date | string | null }).publishedAt
      ?? (ctx.data as { published_at?: Date | string | null }).published_at;
    return {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: ctx.data.title,
      ...(ctx.data.excerpt ? { description: ctx.data.excerpt } : {}),
      ...(publishedAt ? { datePublished: String(publishedAt) } : {}),
      ...(ctx.seo?.ogImage ? { image: ctx.seo.ogImage } : {}),
      ...(canonicalUrl ? { url: canonicalUrl } : {})
    };
  }

  if (ctx.kind === "term" && ctx.data) {
    return {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: ctx.data.name,
      ...(ctx.data.description ? { description: ctx.data.description } : {}),
      ...(canonicalUrl ? { url: canonicalUrl } : {})
    };
  }

  return null;
}

export type SsrApplyFilters = <T = unknown>(hook: string, initialValue: T) => Promise<T>;

async function resolveHtmlLang(
  ctx: UiContext,
  applyFilters?: SsrApplyFilters
): Promise<string> {
  const fallback =
    typeof ctx.locale === "string" && ctx.locale.trim().length > 0
      ? ctx.locale.trim()
      : "en";
  if (!applyFilters) {
    return fallback;
  }
  try {
    const result = await applyFilters<{ lang: string; ctx: UiContext }>("public.html.lang", {
      lang: fallback,
      ctx
    });
    const raw = result && typeof result.lang === "string" ? result.lang.trim() : "";
    return raw.length > 0 ? raw : fallback;
  } catch {
    return fallback;
  }
}

async function resolveHtmlDir(
  ctx: UiContext,
  applyFilters?: SsrApplyFilters
): Promise<"ltr" | "rtl"> {
  const fallback: "ltr" | "rtl" = ctx.dir === "rtl" ? "rtl" : "ltr";
  if (!applyFilters) {
    return fallback;
  }
  try {
    const result = await applyFilters<{ dir: string; ctx: UiContext }>("public.html.dir", {
      dir: fallback,
      ctx
    });
    return result && result.dir === "rtl" ? "rtl" : result && result.dir === "ltr" ? "ltr" : fallback;
  } catch {
    return fallback;
  }
}

function buildHtmlShell(options: {
  bodyHtml: string;
  lang: string;
  dir: "ltr" | "rtl";
  title: string;
  description?: string;
  robots?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogUrl?: string;
  ogType?: string;
  canonicalUrl?: string;
  jsonLd?: Record<string, unknown> | Record<string, unknown>[] | null;
  cssHref: string;
  headCollector?: HeadCollector;
}): string {
  const metaTags: string[] = [];

  if (options.canonicalUrl) {
    metaTags.push(
      `  <link rel="canonical" href="${escapeHtml(options.canonicalUrl)}">`
    );
  }
  if (options.description) {
    metaTags.push(
      `  <meta name="description" content="${escapeHtml(options.description)}">`
    );
  }
  if (options.robots) {
    metaTags.push(
      `  <meta name="robots" content="${escapeHtml(options.robots)}">`
    );
  }
  if (options.ogTitle) {
    metaTags.push(
      `  <meta property="og:title" content="${escapeHtml(options.ogTitle)}">`
    );
  }
  if (options.ogDescription) {
    metaTags.push(
      `  <meta property="og:description" content="${escapeHtml(options.ogDescription)}">`
    );
  }
  if (options.ogImage) {
    metaTags.push(
      `  <meta property="og:image" content="${escapeHtml(options.ogImage)}">`
    );
  }
  if (options.ogUrl) {
    metaTags.push(
      `  <meta property="og:url" content="${escapeHtml(options.ogUrl)}">`
    );
  }
  if (options.ogType) {
    metaTags.push(
      `  <meta property="og:type" content="${escapeHtml(options.ogType)}">`
    );
  }

  const metaBlock = metaTags.length > 0 ? `\n${metaTags.join("\n")}` : "";
  const jsonLdScript = options.jsonLd
    ? `\n  <script type="application/ld+json">${JSON.stringify(options.jsonLd).replace(/</g, "\\u003c")}</script>`
    : "";
  const beforeHeadRaw = options.headCollector ? renderSlotTags(options.headCollector.get("beforeHead")) : "";
  const afterHeadRaw = options.headCollector ? renderSlotTags(options.headCollector.get("afterHead")) : "";
  const beforeBodyRaw = options.headCollector ? renderSlotTags(options.headCollector.get("beforeBody")) : "";
  const afterBodyRaw = options.headCollector ? renderSlotTags(options.headCollector.get("afterBody")) : "";

  const beforeHead = beforeHeadRaw ? `${beforeHeadRaw}\n` : "";
  const afterHead = afterHeadRaw ? `\n${afterHeadRaw}` : "";
  const beforeBody = beforeBodyRaw ? `${beforeBodyRaw}\n` : "";
  const afterBody = afterBodyRaw ? `\n${afterBodyRaw}` : "";

  return `<!DOCTYPE html>
<html lang="${escapeHtml(options.lang)}" dir="${escapeHtml(options.dir)}">
<head>
${beforeHead}  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(options.title)}</title>${metaBlock}${jsonLdScript}
  <link rel="stylesheet" href="${escapeHtml(options.cssHref)}">${afterHead}
</head>
<body>
${beforeBody}${options.bodyHtml}${afterBody}
</body>
</html>`;
}

function buildDefault404Html(siteName: string, lang = "en", dir: "ltr" | "rtl" = "ltr"): string {
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}" dir="${escapeHtml(dir)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(`Not Found — ${siteName}`)}</title>
</head>
<body>
  <main>
    <h1>404 — Page Not Found</h1>
    <p>The page you requested could not be found.</p>
    <p><a href="/">Return home</a></p>
  </main>
</body>
</html>`;
}

function buildSafe500Html(siteName: string, lang = "en", dir: "ltr" | "rtl" = "ltr"): string {
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}" dir="${escapeHtml(dir)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(`Error — ${siteName}`)}</title>
</head>
<body>
  <main>
    <h1>500 — Internal Server Error</h1>
    <p>Something went wrong while rendering this page.</p>
  </main>
</body>
</html>`;
}

export interface ResolveTemplateOptions {
  theme: CompiledThemeModule;
  themeId: string;
  cssHref?: string;
  uiComponents?: Record<string, Component>;
  applyHierarchyFilter?: TemplateHierarchyFilter;
  applyFilters?: SsrApplyFilters;
}

/**
 * Resolves and renders a `UiContext` using the matched theme template (wrapped in
 * `Layout.vue` if present), providing `NEWSDIFY_UI_CONTEXT` and `NEWSDIFY_HEAD_COLLECTOR`.
 * Returns safe 404 HTML when `404.vue` is absent, and safe 500 HTML on render errors.
 */
export async function resolveTemplate(
  ctx: UiContext,
  options: ResolveTemplateOptions
): Promise<RenderThemePageResult> {
  const { theme, themeId } = options;
  const siteName = ctx.site?.name ?? "Newsdify";
  const cssHref =
    options.cssHref ?? `/themes/${encodeURIComponent(themeId)}/theme.css`;

  const templateName = matchTemplateName(
    theme.templates,
    ctx,
    options.applyHierarchyFilter
  );
  const template = templateName ? theme.templates[templateName] : undefined;

  const htmlLang = await resolveHtmlLang(ctx, options.applyFilters);
  const htmlDir = await resolveHtmlDir(ctx, options.applyFilters);

  if (!template) {
    if (ctx.kind === "not_found") {
      return {
        statusCode: ctx.statusCode ?? 404,
        html: buildDefault404Html(siteName, htmlLang, htmlDir),
        templateName: null
      };
    }
    return {
      statusCode: 500,
      html: buildSafe500Html(siteName, htmlLang, htmlDir),
      templateName: null
    };
  }

  try {
    const rootComponent: Component = {
      name: "NewsdifyThemeRoot",
      render() {
        const templateVNode = h(template, { ...ctx });
        if (theme.layout) {
          return h(
            theme.layout,
            { ...ctx },
            { default: () => templateVNode }
          );
        }
        return templateVNode;
      }
    };

    const app = createSSRApp(rootComponent);

    if (options.uiComponents) {
      for (const [name, component] of Object.entries(options.uiComponents)) {
        app.component(name, component);
      }
    }

    const buckets: Record<HeadTagPosition, string[]> = {
      beforeHead: [],
      afterHead: [],
      beforeBody: [],
      afterBody: []
    };
    const headCollector: HeadCollector = {
      push(position, html) {
        buckets[position].push(...html);
      },
      get(position) {
        return buckets[position];
      }
    };

    app.provide(NEWSDIFY_UI_CONTEXT, ctx);
    app.provide(NEWSDIFY_HEAD_COLLECTOR, headCollector);

    Object.assign(app.config.globalProperties, {
      site: ctx.site,
      seo: ctx.seo,
      data: ctx.data,
      categories: ctx.categories ?? [],
      ...(ctx.kind === "content" || ctx.kind === "term"
        ? { items: ctx.items ?? [], pagination: ctx.pagination ?? null }
        : {})
    });

    const bodyHtml = await renderToString(app);

    let seo: UiSeoMeta = ctx.seo ?? {};
    if (options.applyFilters) {
      try {
        const filteredSeo = await options.applyFilters<{ seo: UiSeoMeta; ctx: UiContext }>(
          "public.seo.meta",
          { seo, ctx }
        );
        if (filteredSeo && typeof filteredSeo.seo === "object" && filteredSeo.seo !== null) {
          seo = filteredSeo.seo;
        }
      } catch {
        // Keep previous seo on filter failure
      }
    }

    let jsonLd: Record<string, unknown> | Record<string, unknown>[] | null = buildJsonLd(ctx);
    if (options.applyFilters) {
      try {
        const filteredJsonLd = await options.applyFilters<{
          jsonLd: Record<string, unknown> | Record<string, unknown>[] | null;
          ctx: UiContext;
        }>("public.json_ld", { jsonLd, ctx });
        if (filteredJsonLd && "jsonLd" in filteredJsonLd) {
          jsonLd = filteredJsonLd.jsonLd;
        }
      } catch {
        // Keep previous jsonLd on filter failure
      }
    }

    if (options.applyFilters) {
      try {
        const filteredHead = await options.applyFilters<{ tags: HeadTag[]; ctx: UiContext }>(
          "public.head.tags",
          { tags: [], ctx }
        );
        if (filteredHead && Array.isArray(filteredHead.tags)) {
          for (const tag of filteredHead.tags) {
            if (
              tag &&
              typeof tag.html === "string" &&
              (tag.position === "beforeHead" ||
                tag.position === "afterHead" ||
                tag.position === "beforeBody" ||
                tag.position === "afterBody")
            ) {
              headCollector.push(tag.position, [tag.html]);
            }
          }
        }
      } catch {
        // Skip head tags on filter failure
      }
    }

    const title = seo.title ?? siteName;
    const description = seo.description ?? ctx.site?.description;
    const canonicalUrl = seo.canonicalUrl ?? ctx.canonicalUrl;
    const html = buildHtmlShell({
      bodyHtml,
      lang: htmlLang,
      dir: htmlDir,
      title,
      description,
      robots: seo.robots,
      ogTitle: seo.ogTitle ?? title,
      ogDescription: seo.ogDescription ?? description,
      ogImage: seo.ogImage,
      ogUrl: canonicalUrl,
      ogType: seo.ogType,
      canonicalUrl,
      jsonLd,
      cssHref,
      headCollector
    });

    return {
      statusCode: ctx.statusCode ?? 200,
      html,
      templateName
    };
  } catch (error) {
    return {
      statusCode: 500,
      html: buildSafe500Html(siteName, htmlLang, htmlDir),
      templateName,
      error
    };
  }
}
