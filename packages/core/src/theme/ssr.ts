import { createSSRApp, h, type Component, type InjectionKey } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  NEWSDIFY_HEAD_COLLECTOR,
  NEWSDIFY_UI_CONTEXT,
  type HeadCollector,
  type HeadTagPosition,
  type UiContext
} from "../interfaces/index.js";
import { matchTemplateName, type TemplateHierarchyFilter } from "./hierarchy.js";

export interface PublicSite {
  name: string;
  domain?: string;
  description?: string;
}

export interface PublicMedia {
  url: string;
  alt?: string;
  width?: number;
  height?: number;
}

export interface PublicTermSummary {
  id?: string;
  name: string;
  slug: string;
  taxonomy?: string;
  description?: string;
  cover?: PublicMedia | null;
}

export interface PublicArticleSummary {
  id?: string;
  title: string;
  slug: string;
  excerpt?: string;
  publishedAt?: string | Date | null;
  cover?: PublicMedia | null;
  categories?: PublicTermSummary[];
  primaryCategory?: PublicTermSummary | null;
}

export interface PublicArticleDetail extends PublicArticleSummary {
  body: string;
  tags?: PublicTermSummary[];
}

export interface PublicPageDetail {
  id?: string;
  title: string;
  slug: string;
  body: string;
  excerpt?: string;
  cover?: PublicMedia | null;
}

export interface PublicPagination {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface PublicRouteInfo {
  kind: "home" | "category" | "article" | "page" | "not_found";
  pathname: string;
  slug?: string;
  page?: number;
}

export interface PublicPageContext {
  site: PublicSite;
  route: PublicRouteInfo;
  article?: PublicArticleDetail | null;
  page?: PublicPageDetail | null;
  articles?: PublicArticleSummary[];
  category?: PublicTermSummary | null;
  categories?: PublicTermSummary[];
  pagination?: PublicPagination | null;
}

export const NEWSDIFY_PAGE_CONTEXT: InjectionKey<PublicPageContext> =
  Symbol.for("newsdify.page_context");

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

export interface RenderThemePageOptions {
  theme: CompiledThemeModule;
  themeId: string;
  templateName: string | null;
  pageContext: PublicPageContext;
  statusCode?: number;
  seo?: ThemeSeoMetadata;
  cssHref?: string;
  uiComponents?: Record<string, Component>;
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

function defaultSeoTitle(ctx: PublicPageContext): string {
  if (ctx.article?.title) {
    return `${ctx.article.title} — ${ctx.site.name}`;
  }
  if (ctx.page?.title) {
    return `${ctx.page.title} — ${ctx.site.name}`;
  }
  if (ctx.category?.name) {
    return `${ctx.category.name} — ${ctx.site.name}`;
  }
  if (ctx.route.kind === "not_found") {
    return `Not Found — ${ctx.site.name}`;
  }
  return ctx.site.name;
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

function buildHtmlShell(options: {
  bodyHtml: string;
  title: string;
  description?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogUrl?: string;
  ogType?: string;
  canonicalUrl?: string;
  jsonLd?: Record<string, unknown> | null;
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
<html lang="en">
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

function buildDefault404Html(siteName: string): string {
  return `<!DOCTYPE html>
<html lang="en">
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

function buildSafe500Html(siteName: string): string {
  return `<!DOCTYPE html>
<html lang="en">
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

/**
 * Renders a theme page using a fresh per-request Vue 3 SSR app instance.
 * Registers all `@newsdify/ui` components globally, exposes page context via
 * `globalProperties`, `provide(NEWSDIFY_PAGE_CONTEXT, ...)`, and root props,
 * emits pure HTML + CSS link (zero client JS), and isolates SSR errors.
 */
export async function renderThemePage(
  options: RenderThemePageOptions
): Promise<RenderThemePageResult> {
  const { theme, themeId, templateName, pageContext, seo } = options;
  const siteName = pageContext.site?.name ?? "Newsdify";
  const cssHref =
    options.cssHref ?? `/themes/${encodeURIComponent(themeId)}/theme.css`;

  const template = templateName ? theme.templates[templateName] : undefined;
  if (!template) {
    if (pageContext.route.kind === "not_found") {
      return {
        statusCode: options.statusCode ?? 404,
        html: buildDefault404Html(siteName),
        templateName: null
      };
    }
    return {
      statusCode: 500,
      html: buildSafe500Html(siteName),
      templateName: null
    };
  }

  try {
    const rootComponent: Component = {
      name: "NewsdifyThemeRoot",
      render() {
        const templateVNode = h(template, { ...pageContext });
        if (theme.layout) {
          return h(
            theme.layout,
            { ...pageContext },
            { default: () => templateVNode }
          );
        }
        return templateVNode;
      }
    };

    // Fresh per-request Vue SSR app (never share a singleton across requests)
    const app = createSSRApp(rootComponent);

    if (options.uiComponents) {
      for (const [name, component] of Object.entries(options.uiComponents)) {
        app.component(name, component);
      }
    }

    // Fresh per-request collector for useBeforeHead / useAfterHead / useBeforeBody / useAfterBody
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

    app.provide(NEWSDIFY_PAGE_CONTEXT, pageContext);
    app.provide(NEWSDIFY_HEAD_COLLECTOR, headCollector);

    Object.assign(app.config.globalProperties, {
      site: pageContext.site,
      route: pageContext.route,
      article: pageContext.article ?? null,
      page: pageContext.page ?? null,
      articles: pageContext.articles ?? [],
      category: pageContext.category ?? null,
      categories: pageContext.categories ?? [],
      pagination: pageContext.pagination ?? null
    });

    const bodyHtml = await renderToString(app);
    const title = seo?.title ?? defaultSeoTitle(pageContext);
    const description =
      seo?.description ??
      pageContext.article?.excerpt ??
      pageContext.page?.excerpt ??
      pageContext.category?.description ??
      pageContext.site.description;

    const html = buildHtmlShell({
      bodyHtml,
      title,
      description,
      ogTitle: seo?.ogTitle ?? title,
      ogDescription: seo?.ogDescription ?? description,
      ogImage: seo?.ogImage,
      ogUrl: seo?.ogUrl,
      ogType: seo?.ogType,
      cssHref,
      headCollector
    });

    const statusCode =
      options.statusCode ?? (pageContext.route.kind === "not_found" ? 404 : 200);

    return {
      statusCode,
      html,
      templateName
    };
  } catch (error) {
    return {
      statusCode: 500,
      html: buildSafe500Html(siteName),
      templateName,
      error
    };
  }
}

export interface ResolveTemplateOptions {
  theme: CompiledThemeModule;
  themeId: string;
  cssHref?: string;
  uiComponents?: Record<string, Component>;
  applyHierarchyFilter?: TemplateHierarchyFilter;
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

  if (!template) {
    if (ctx.kind === "not_found") {
      return {
        statusCode: ctx.statusCode ?? 404,
        html: buildDefault404Html(siteName),
        templateName: null
      };
    }
    return {
      statusCode: 500,
      html: buildSafe500Html(siteName),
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
    const title = ctx.seo?.title ?? siteName;
    const description = ctx.seo?.description ?? ctx.site?.description;

    const canonicalUrl = ctx.seo?.canonicalUrl ?? ctx.canonicalUrl;
    const html = buildHtmlShell({
      bodyHtml,
      title,
      description,
      ogTitle: ctx.seo?.ogTitle ?? title,
      ogDescription: ctx.seo?.ogDescription ?? description,
      ogImage: ctx.seo?.ogImage,
      ogUrl: canonicalUrl,
      ogType: ctx.seo?.ogType,
      canonicalUrl,
      jsonLd: buildJsonLd(ctx),
      cssHref,
      headCollector
    });

    return {
      statusCode: ctx.statusCode ?? (ctx.kind === "not_found" ? 404 : 200),
      html,
      templateName
    };
  } catch (error) {
    return {
      statusCode: 500,
      html: buildSafe500Html(siteName),
      templateName,
      error
    };
  }
}
