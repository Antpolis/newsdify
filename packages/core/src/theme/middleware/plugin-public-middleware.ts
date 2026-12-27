import type { RequestHandler } from "express";
import type { PublicMiddlewareHandler } from "../../interfaces/plugin.ts";

export interface RegisteredPluginPublicMiddleware {
  pluginId: string;
  handler: PublicMiddlewareHandler;
  order?: number;
}

const DEFAULT_MIDDLEWARE_ORDER = 10;

export function createPluginPublicMiddlewareRunner(
  getMiddlewares: () => readonly RegisteredPluginPublicMiddleware[],
  onError?: (pluginId: string, err: unknown) => void
): RequestHandler {
  return async (req, res, next) => {
    const entries = [...getMiddlewares()].sort(
      (a, b) => (a.order ?? DEFAULT_MIDDLEWARE_ORDER) - (b.order ?? DEFAULT_MIDDLEWARE_ORDER)
    );

    for (const entry of entries) {
      if (res.headersSent) {
        return;
      }

      let calledNext = false;
      try {
        await new Promise<void>((resolve, reject) => {
          const done = (err?: unknown) => {
            if (err !== undefined) {
              reject(err);
              return;
            }
            calledNext = true;
            resolve();
          };

          try {
            const result = entry.handler(req, res, done);
            if (result && typeof (result as Promise<void>).then === "function") {
              (result as Promise<void>).then(
                () => {
                  if (!calledNext) {
                    resolve();
                  }
                },
                (err) => reject(err)
              );
            } else if (res.headersSent && !calledNext) {
              resolve();
            }
          } catch (err) {
            reject(err);
          }
        });
      } catch (err) {
        onError?.(entry.pluginId, err);
        continue;
      }

      if (res.headersSent || !calledNext) {
        return;
      }
    }

    if (!res.headersSent) {
      next();
    }
  };
}
