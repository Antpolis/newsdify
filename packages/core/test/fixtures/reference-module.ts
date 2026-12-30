import type { CoreModuleDefinition } from "../../src/interfaces/index.js";
import type { UiContext, UiSeoMeta, HeadTag } from "../../src/theme/index.js";
import { SettingsRepository } from "../../src/repo/settings.repo.js";

export interface ReferenceModuleState {
  eventsReceived: string[];
  hasSettingsRepoClass: boolean;
}

export function createReferenceModule(options: {
  id?: string;
  lang?: string;
  throwOnFilter?: boolean;
  throwOnEvent?: boolean;
} = {}): { module: CoreModuleDefinition; state: ReferenceModuleState } {
  const id = options.id ?? "ref-test";
  const lang = options.lang ?? "fr";
  const state: ReferenceModuleState = {
    eventsReceived: [],
    // Verifies AC-2: direct import of @newsdify/core internal class
    hasSettingsRepoClass: typeof SettingsRepository === "function"
  };

  const module: CoreModuleDefinition = {
    id,
    name: "Reference Test Module",
    description: "Test-only reference core module verifying SPEC-008 extension points",
    version: "1.0.0",
    setup(ctx) {
      // Root public routes
      ctx.publicRoutes.get("/test-module.txt", () => ({
        ok: true,
        moduleId: id,
        source: "reference-module"
      }));
      ctx.publicRoutes.get("/robots.txt", () => ({
        ok: true,
        source: "dynamic-robots"
      }));
      ctx.publicRoutes.get("/ref-throw", () => {
        throw new Error("boom in reference route");
      });

      // Module Admin API sub-routes
      ctx.adminRoutes.get("/ping", () => ({ pong: true, moduleId: id }));
      ctx.adminRoutes.post("/action", () => ({ acted: true, moduleId: id }));

      // Event listener
      ctx.events.on("ref.ping", (payload) => {
        if (options.throwOnEvent) {
          throw new Error("boom in reference event");
        }
        state.eventsReceived.push(JSON.stringify(payload ?? null));
      });

      // SSR & context filter hooks
      ctx.filters.add<UiContext, UiContext>("public.context.resolved", (uiCtx) => {
        return {
          ...uiCtx,
          site: {
            ...uiCtx.site,
            name: `${uiCtx.site.name} [ref-mod]`
          }
        };
      });

      ctx.filters.add<{ seo: UiSeoMeta; ctx: UiContext }, { seo: UiSeoMeta; ctx: UiContext }>(
        "public.seo.meta",
        (value) => ({
          ...value,
          seo: {
            ...value.seo,
            title: `${value.seo.title ?? "Page"} | RefSEO`
          }
        })
      );

      ctx.filters.add<{ tags: HeadTag[]; ctx: UiContext }, { tags: HeadTag[]; ctx: UiContext }>(
        "public.head.tags",
        (value) => ({
          ...value,
          tags: [
            ...value.tags,
            { tag: "meta", attrs: { name: "x-ref-module", content: id } }
          ]
        })
      );

      ctx.filters.add<{ jsonLd: Record<string, unknown> | null; ctx: UiContext }>(
        "public.json_ld",
        (value) => ({
          ...value,
          jsonLd: {
            ...(value.jsonLd ?? {}),
            "x-ref-module": id
          }
        })
      );

      ctx.filters.add<{ lang: string; ctx: UiContext }>("public.html.lang", (value) => {
        if (options.throwOnFilter) {
          throw new Error("boom in html.lang filter");
        }
        return { ...value, lang };
      });
    }
  };

  return { module, state };
}
