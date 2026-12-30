import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import { v7 as uuidv7 } from "uuid";
import type { CoreModuleContext } from "../src/interfaces/index.js";
import { BUILT_IN_MODULES } from "../src/modules/index.js";
import { registerMultiLangAdminRoutes } from "../src/modules/multilang/admin-routes.js";
import {
  DEFAULT_MULTILANG_SETTINGS,
  detectLocaleDir,
  isValidBcp47Locale,
  mergeMultiLangSettings,
  multilangModule,
  validateLinkTranslationBody,
  validateMultiLangSettings,
  type MultiLangSettings,
  type MultiLangStorage
} from "../src/modules/multilang/index.js";

type RouteHandler = (req: Request, res: Response) => Promise<void> | void;

function createMockCtx() {
  const routes = new Map<string, RouteHandler>();
  const register = (method: string) => (path: string, handler: RouteHandler) => {
    routes.set(`${method} ${path}`, handler);
  };
  const ctx = {
    moduleId: "multilang",
    db: null,
    logger: {
      info: () => {},
      warn: () => {},
      error: () => {}
    },
    adminRoutes: {
      get: register("GET"),
      post: register("POST"),
      put: register("PUT"),
      delete: register("DELETE")
    },
    services: {
      register: () => {},
      get: () => undefined
    }
  } as unknown as CoreModuleContext;
  return { ctx, routes };
}

function createMockRes() {
  let statusCode = 200;
  let body: unknown = undefined;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(data: unknown) {
      body = data;
      return res;
    }
  } as unknown as Response;
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body
  };
}

describe("SPEC-010 #96 Multi-Lang core module", () => {
  it("registers multilangModule in BUILT_IN_MODULES without defaultEnabled", () => {
    const found = BUILT_IN_MODULES.find((m) => m.id === "multilang");
    assert.ok(found, "multilangModule should be in BUILT_IN_MODULES");
    assert.equal(found, multilangModule);
    assert.equal(found.defaultEnabled, undefined);
  });

  it("validates BCP-47 locale codes and detects RTL direction", () => {
    assert.equal(isValidBcp47Locale("en-US"), true);
    assert.equal(isValidBcp47Locale("th-TH"), true);
    assert.equal(isValidBcp47Locale("zh-Hans-CN"), true);
    assert.equal(isValidBcp47Locale("ar-SA"), true);
    assert.equal(isValidBcp47Locale("en"), false);
    assert.equal(isValidBcp47Locale("EN-us"), false);
    assert.equal(isValidBcp47Locale("../etc/passwd"), false);
    assert.equal(isValidBcp47Locale(null), false);

    assert.equal(detectLocaleDir("en-US"), "ltr");
    assert.equal(detectLocaleDir("th-TH"), "ltr");
    assert.equal(detectLocaleDir("ar-SA"), "rtl");
    assert.equal(detectLocaleDir("he-IL"), "rtl");
  });

  it("validates Multi-Lang settings payload", () => {
    const ok = validateMultiLangSettings({
      defaultLocale: "en-US",
      locales: [
        { code: "en-US", label: "English (US)" },
        { code: "ar-SA", label: "Arabic" }
      ]
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.data.prefixDefaultLocale, false);
      assert.equal(ok.data.locales[0]?.dir, "ltr");
      assert.equal(ok.data.locales[1]?.dir, "rtl");
    }

    assert.equal(
      validateMultiLangSettings({
        defaultLocale: "fr-FR",
        locales: [{ code: "en-US", label: "English" }]
      }).ok,
      false
    );

    assert.equal(
      validateMultiLangSettings({
        defaultLocale: "en-US",
        locales: [
          { code: "en-US", label: "English" },
          { code: "en-US", label: "English Duplicate" }
        ]
      }).ok,
      false
    );

    assert.equal(
      validateMultiLangSettings({
        defaultLocale: "en-US",
        locales: [{ code: "en-US", label: "English", dir: "diagonal" }]
      }).ok,
      false
    );

    assert.equal(
      validateMultiLangSettings({
        defaultLocale: "en-US",
        locales: [{ code: "bad_code", label: "Bad" }]
      }).ok,
      false
    );
  });

  it("validates translation link body UUID", () => {
    const validId = uuidv7();
    assert.deepEqual(validateLinkTranslationBody({ targetId: validId }), {
      ok: true,
      data: { targetId: validId }
    });
    assert.equal(validateLinkTranslationBody({ targetId: "not-a-uuid" }).ok, false);
    assert.equal(validateLinkTranslationBody(null).ok, false);
  });

  it("merges stored settings safely with defaults", () => {
    const defaults = mergeMultiLangSettings(null);
    assert.deepEqual(defaults, DEFAULT_MULTILANG_SETTINGS);

    const merged = mergeMultiLangSettings({
      defaultLocale: "th-TH",
      prefixDefaultLocale: true,
      locales: [
        { code: "en-US", label: "English", dir: "ltr" },
        { code: "th-TH", label: "ไทย", dir: "ltr" },
        { code: "invalid", label: "Skip me" }
      ]
    });
    assert.equal(merged.defaultLocale, "th-TH");
    assert.equal(merged.prefixDefaultLocale, true);
    assert.equal(merged.locales.length, 2);
  });

  it("enforces RBAC and handles settings & translation admin routes", async () => {
    const { ctx, routes } = createMockCtx();
    let storedSettings: MultiLangSettings = { ...DEFAULT_MULTILANG_SETTINGS };
    const idA = uuidv7();
    const idB = uuidv7();
    const groupId = uuidv7();

    const mockStorage = {
      getSettings: async () => storedSettings,
      saveSettings: async (data: MultiLangSettings) => {
        storedSettings = data;
        return data;
      },
      getContentTranslations: async (id: string) => ({
        entityId: id,
        locale: "en-US",
        translationGroupId: null,
        translations: [],
        missingLocales: []
      }),
      linkContentTranslation: async (id: string, targetId: string) => ({
        ok: true as const,
        data: {
          entityId: id,
          locale: "en-US",
          translationGroupId: groupId,
          translations: [
            { id, locale: "en-US", slug: "a" },
            { id: targetId, locale: "th-TH", slug: "a" }
          ],
          missingLocales: []
        }
      }),
      unlinkContentTranslation: async () => true,
      getTermTranslations: async (id: string) => ({
        entityId: id,
        locale: "en-US",
        translationGroupId: null,
        translations: [],
        missingLocales: []
      }),
      linkTermTranslation: async (id: string, targetId: string) => ({
        ok: true as const,
        data: {
          entityId: id,
          locale: "en-US",
          translationGroupId: groupId,
          translations: [
            { id, locale: "en-US", slug: "cat" },
            { id: targetId, locale: "th-TH", slug: "cat" }
          ],
          missingLocales: []
        }
      }),
      unlinkTermTranslation: async () => true
    } as unknown as MultiLangStorage;

    registerMultiLangAdminRoutes(ctx, mockStorage);

    // Editor can GET settings, cannot PUT settings
    {
      const mock = createMockRes();
      await routes.get("GET /settings")!(
        { user: { id: "u1", role: "editor" } } as unknown as Request,
        mock.res
      );
      assert.equal(mock.getStatus(), 200);
    }
    {
      const mock = createMockRes();
      await routes.get("PUT /settings")!(
        { user: { id: "u1", role: "editor" }, body: {} } as unknown as Request,
        mock.res
      );
      assert.equal(mock.getStatus(), 403);
    }

    // Admin can PUT valid settings
    {
      const mock = createMockRes();
      await routes.get("PUT /settings")!(
        {
          user: { id: "a1", role: "admin" },
          body: {
            defaultLocale: "en-US",
            prefixDefaultLocale: true,
            locales: [
              { code: "en-US", label: "English (US)" },
              { code: "th-TH", label: "ไทย" }
            ]
          }
        } as unknown as Request,
        mock.res
      );
      assert.equal(mock.getStatus(), 200);
      assert.equal(storedSettings.prefixDefaultLocale, true);
    }

    // Invalid UUID returns 400
    {
      const mock = createMockRes();
      await routes.get("GET /translations/content/:id")!(
        { user: { id: "u1", role: "editor" }, params: { id: "bad-id" } } as unknown as Request,
        mock.res
      );
      assert.equal(mock.getStatus(), 400);
    }

    // Content link & unlink succeed for editor
    {
      const mock = createMockRes();
      await routes.get("POST /translations/content/:id/link")!(
        {
          user: { id: "u1", role: "editor" },
          params: { id: idA },
          body: { targetId: idB }
        } as unknown as Request,
        mock.res
      );
      assert.equal(mock.getStatus(), 200);
      assert.equal((mock.getBody() as { translationGroupId: string }).translationGroupId, groupId);
    }
    {
      const mock = createMockRes();
      await routes.get("DELETE /translations/content/:id/link")!(
        {
          user: { id: "u1", role: "editor" },
          params: { id: idA }
        } as unknown as Request,
        mock.res
      );
      assert.equal(mock.getStatus(), 200);
    }

    // Term link & unlink succeed for editor
    {
      const mock = createMockRes();
      await routes.get("POST /translations/term/:id/link")!(
        {
          user: { id: "u1", role: "editor" },
          params: { id: idA },
          body: { targetId: idB }
        } as unknown as Request,
        mock.res
      );
      assert.equal(mock.getStatus(), 200);
    }
    {
      const mock = createMockRes();
      await routes.get("DELETE /translations/term/:id/link")!(
        {
          user: { id: "u1", role: "editor" },
          params: { id: idA }
        } as unknown as Request,
        mock.res
      );
      assert.equal(mock.getStatus(), 200);
    }
  });
});
