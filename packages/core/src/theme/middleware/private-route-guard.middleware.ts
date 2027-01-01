import type { Request, RequestHandler } from "express";
import { authenticateRequest, type AuthenticatedSession } from "../../admin/auth.ts";
import type { NewsdifyDatabase } from "../../db/client.ts";
import type { NotFoundContext } from "../../interfaces/ui-context.ts";

export interface PrivateRouteGuardDeps {
  db?: NewsdifyDatabase;
  authenticate?: (req: Request) => Promise<AuthenticatedSession | null>;
  authorize?: (session: AuthenticatedSession, req: Request) => boolean | Promise<boolean>;
}

function isPubliclyVisible(data: { status: string; publishedAt?: string | Date | null }): boolean {
  if (data.status !== "published") return false;
  if (data.publishedAt == null) return true;
  const publishedTime =
    data.publishedAt instanceof Date ? data.publishedAt.getTime() : Date.parse(data.publishedAt);
  return !Number.isNaN(publishedTime) && publishedTime <= Date.now();
}

export function createPrivateRouteGuardMiddleware(
  deps: PrivateRouteGuardDeps
): RequestHandler {
  return async (req, res, next) => {
    try {
      const ctx = req.uiContext;
      if (!ctx || ctx.kind !== "content" || !ctx.data || isPubliclyVisible(ctx.data)) {
        next();
        return;
      }

      const session = deps.authenticate
        ? await deps.authenticate(req)
        : deps.db
          ? await authenticateRequest(deps.db, req)
          : null;

      const authorized = session
        ? deps.authorize
          ? await deps.authorize(session, req)
          : true
        : false;

      if (!session || !authorized) {
        const notFound: NotFoundContext = {
          kind: "not_found",
          statusCode: 404,
          requestUrl: ctx.requestUrl,
          canonicalUrl: ctx.canonicalUrl,
          site: ctx.site,
          seo: {
            title: `Not Found | ${ctx.site.name}`,
            canonicalUrl: ctx.canonicalUrl,
            ogType: "website"
          },
          categories: ctx.categories,
          data: null
        };
        req.uiContext = notFound;
        next();
        return;
      }

      res.setHeader("Cache-Control", "private, no-store");
      next();
    } catch (err) {
      next(err);
    }
  };
}
