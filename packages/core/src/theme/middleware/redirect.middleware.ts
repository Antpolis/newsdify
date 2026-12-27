import type { RequestHandler } from "express";
import { isSafeRedirectTarget } from "../hierarchy.ts";

function isSafeRelativeRedirectTarget(target: string): boolean {
  if (typeof target !== "string") {
    return false;
  }
  const trimmed = target.trim();
  if (!trimmed.startsWith("/")) {
    return false;
  }
  return isSafeRedirectTarget(trimmed);
}

function extractQueryString(originalUrl: string | undefined): string {
  if (!originalUrl) {
    return "";
  }
  const hashIndex = originalUrl.indexOf("#");
  const withoutHash = hashIndex === -1 ? originalUrl : originalUrl.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  if (queryIndex === -1) {
    return "";
  }
  return withoutHash.slice(queryIndex);
}

export function createRedirectMiddleware(): RequestHandler {
  return (req, res, next) => {
    const ctx = req.uiContext;
    if (!ctx) {
      next();
      return;
    }

    if (
      ctx.redirect &&
      isSafeRelativeRedirectTarget(ctx.redirect.to) &&
      ctx.redirect.to !== ctx.requestUrl
    ) {
      res.redirect(ctx.redirect.statusCode, ctx.redirect.to);
      return;
    }

    if (
      ctx.kind !== "not_found" &&
      ctx.canonicalUrl !== ctx.requestUrl &&
      isSafeRelativeRedirectTarget(ctx.canonicalUrl)
    ) {
      const targetPath = ctx.canonicalUrl;
      if (targetPath !== ctx.requestUrl) {
        const query = extractQueryString(req.originalUrl);
        const target = query ? `${targetPath}${query}` : targetPath;
        res.redirect(301, target);
        return;
      }
    }

    next();
  };
}
