import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  ADMIN_LOCALE_STORAGE_KEY,
  getCatalog,
  locale,
  setLocale,
  t,
} from "../src/ui/i18n/index.ts";

describe("Admin UI i18n", () => {
  const storage = new Map<string, string>();
  const docEl = { lang: "", dir: "" };

  beforeEach(() => {
    storage.clear();
    docEl.lang = "";
    docEl.dir = "";
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { documentElement: docEl },
    });
    setLocale("en-US");
  });

  it("translates keys in en-US and th-TH", () => {
    assert.equal(t("nav.dashboard"), "Dashboard");
    assert.equal(t("auth.logout"), "Log out");

    setLocale("th-TH");
    assert.equal(locale.value, "th-TH");
    assert.equal(t("nav.dashboard"), "แดชบอร์ด");
    assert.equal(t("auth.logout"), "ออกจากระบบ");
  });

  it("maintains full catalog key parity between en-US and th-TH", () => {
    const enKeys = Object.keys(getCatalog("en-US")).sort();
    const thKeys = Object.keys(getCatalog("th-TH")).sort();
    assert.deepEqual(thKeys, enKeys);
  });

  it("interpolates named parameters", () => {
    assert.equal(
      t("common.greeting", { email: "admin@example.com", role: "admin" }),
      "Signed in as admin@example.com (admin)",
    );
    assert.equal(
      t("common.greeting", { email: "admin@example.com" }),
      "Signed in as admin@example.com ({role})",
    );
  });

  it("falls back to raw key when missing everywhere", () => {
    assert.equal(t("does.not.exist"), "does.not.exist");
    setLocale("th-TH");
    assert.equal(t("does.not.exist"), "does.not.exist");
  });

  it("persists locale to localStorage and syncs document lang/dir", () => {
    setLocale("th-TH");
    assert.equal(storage.get(ADMIN_LOCALE_STORAGE_KEY), "th-TH");
    assert.equal(docEl.lang, "th-TH");
    assert.equal(docEl.dir, "ltr");
  });

  it("ignores unsupported locales", () => {
    setLocale("xx-YY" as "en-US");
    assert.equal(locale.value, "en-US");
  });
});
