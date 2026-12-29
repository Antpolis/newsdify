import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { getTemplateCandidates } from "../src/theme/hierarchy.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");
const defaultThemeDir = path.join(repoRoot, "site/themes/default");

describe("default theme Phase 1 polish", () => {
  it("contains no placeholder GTM-XXXXXXX scripts in Layout.vue or theme.ts", () => {
    const layoutSource = fs.readFileSync(path.join(defaultThemeDir, "Layout.vue"), "utf8");
    const themeSource = fs.readFileSync(path.join(defaultThemeDir, "theme.ts"), "utf8");

    assert.equal(layoutSource.includes("GTM-XXXXXXX"), false);
    assert.equal(layoutSource.includes("googletagmanager.com"), false);
    assert.equal(themeSource.includes("GTM-XXXXXXX"), false);
    assert.equal(themeSource.includes("googletagmanager.com"), false);
  });

  it("includes archive.vue and resolves tag taxonomy to archive", () => {
    const archivePath = path.join(defaultThemeDir, "archive.vue");
    assert.equal(fs.existsSync(archivePath), true);

    const availableTemplates = new Set(
      fs
        .readdirSync(defaultThemeDir)
        .filter((file) => file.endsWith(".vue") && file !== "Layout.vue")
        .map((file) => file.slice(0, -4))
    );

    const candidates = getTemplateCandidates({
      kind: "term",
      taxonomy: "tag",
      data: {
        id: "term-1",
        taxonomy: "tag",
        slug: "news",
        name: "News",
        description: "Latest news",
        parentId: null,
        createdAt: "2026-01-01T00:00:00.000Z"
      },
      items: [],
      site: { name: "Test Site", url: "https://example.com" },
      request: { path: "/tag/news", query: {}, method: "GET" }
    });
    const resolved = candidates.find((candidate) => availableTemplates.has(candidate));

    assert.equal(resolved, "archive");
  });

  it("article.vue uses coverMedia.alt, renders author name, and links tags", () => {
    const articleSource = fs.readFileSync(path.join(defaultThemeDir, "article.vue"), "utf8");

    assert.equal(articleSource.includes("coverMedia.altText"), false);
    assert.equal(articleSource.includes("coverMedia.alt"), true);
    assert.equal(articleSource.includes("nd-article-author"), true);
    assert.equal(articleSource.includes("'/tag/' + tag.slug"), true);
  });
});
