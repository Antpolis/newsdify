import type { RequestHandler } from "express";
import type { UiContext } from "../../interfaces/ui-context.js";
import { resolveTemplate, type ResolveTemplateOptions } from "../ssr.js";

export interface ResolveTemplateMiddlewareDeps {
  getThemeOptions: () => ResolveTemplateOptions | undefined;
  emitEvent?: (event: string, payload: unknown) => Promise<void>;
  applyFilters?: <T = unknown>(hook: string, initialValue: T) => Promise<T>;
  onError?: (err: unknown, ctx: UiContext) => void;
}

export function createResolveTemplateMiddleware(
  deps: ResolveTemplateMiddlewareDeps
): RequestHandler {
  return async (req, res, next) => {
    const ctx = req.uiContext;
    if (!ctx) {
      next();
      return;
    }

    const themeOptions = deps.getThemeOptions();
    if (!themeOptions) {
      next();
      return;
    }

    try {
      const result = await resolveTemplate(ctx, {
        ...themeOptions,
        applyFilters: themeOptions.applyFilters ?? deps.applyFilters
      });
      if (result.error) {
        deps.onError?.(result.error, ctx);
      }

      if (deps.emitEvent) {
        await deps.emitEvent("theme.rendered", {
          templateName: result.templateName,
          statusCode: result.statusCode,
          path: ctx.requestUrl,
          kind: ctx.kind
        });
      }

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(result.statusCode).send(result.html);
    } catch (err) {
      deps.onError?.(err, ctx);
      res
        .status(500)
        .setHeader("Content-Type", "text/html; charset=utf-8")
        .send(
          '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Error</title></head><body><main><h1>500 — Internal Server Error</h1><p>Something went wrong while rendering this page.</p></main></body></html>'
        );
    }
  };
}
