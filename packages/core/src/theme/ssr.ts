import { createSSRApp, h, type Component } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  NEWSDIFY_PAGE_CONTEXT,
  NEWSDIFY_UI_COMPONENTS,
  type PublicPageContext
} from "@newsdify/sdk/ui";

export interface CompiledThemeModule {
  layout?: Component;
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

function buildHtmlShell(options: {
  bodyHtml: string;
  title: string;
  description?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogUrl?: string;
  ogType?: string;
  cssHref: string;
}): string {
  const metaTags: string[] = [];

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

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(options.title)}</title>${metaBlock}
  <link rel="stylesheet" href="${escapeHtml(options.cssHref)}">
</head>
<body>
${options.bodyHtml}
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

    for (const [name, component] of Object.entries(NEWSDIFY_UI_COMPONENTS)) {
      app.component(name, component);
    }

    app.provide(NEWSDIFY_PAGE_CONTEXT, pageContext);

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
      cssHref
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
