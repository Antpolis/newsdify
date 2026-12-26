import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ADMIN_HOOKS,
  contentTypeRegistry,
  contentStatusRegistry,
  termTaxonomyRegistry,
  userRoleRegistry,
  createRegistry,
  getRolePermissions,
  canPerform,
  type AdminUserContext
} from "../src/admin/index.js";

describe("admin registries", () => {
  it("registers built-in content types: article and page", () => {
    assert.equal(contentTypeRegistry.has("article"), true);
    assert.equal(contentTypeRegistry.has("page"), true);
    assert.equal(contentTypeRegistry.has("nonexistent"), false);

    const names = contentTypeRegistry.list().map((item) => item.name);
    assert.deepEqual(names, ["article", "page"]);
  });

  it("registers built-in content statuses: draft and published", () => {
    assert.equal(contentStatusRegistry.has("draft"), true);
    assert.equal(contentStatusRegistry.has("published"), true);
    assert.equal(contentStatusRegistry.has("archived"), false);
  });

  it("registers built-in term taxonomies: category and tag", () => {
    assert.equal(termTaxonomyRegistry.has("category"), true);
    assert.equal(termTaxonomyRegistry.has("tag"), true);
    assert.equal(termTaxonomyRegistry.has("series"), false);
  });

  it("registers built-in user roles: admin, editor, and author", () => {
    assert.equal(userRoleRegistry.has("admin"), true);
    assert.equal(userRoleRegistry.has("editor"), true);
    assert.equal(userRoleRegistry.has("author"), true);
    assert.equal(userRoleRegistry.has("guest"), false);
  });

  it("supports extensible registration on custom registries without DB enums", () => {
    const custom = createRegistry([
      { name: "article", label: "Article" }
    ]);
    assert.equal(custom.has("article"), true);
    assert.equal(custom.has("newsletter"), false);

    custom.register({ name: "newsletter", label: "Newsletter" });
    assert.equal(custom.has("newsletter"), true);
    assert.equal(custom.get("newsletter")?.label, "Newsletter");
    assert.equal(custom.list().length, 2);
  });
});

describe("RBAC policy", () => {
  const admin: AdminUserContext = { id: "user-admin", role: "admin" };
  const editor: AdminUserContext = { id: "user-editor", role: "editor" };
  const author: AdminUserContext = { id: "user-author", role: "author" };
  const unknown: AdminUserContext = { id: "user-unknown", role: "guest" };

  it("grants admin full permissions across all resources", () => {
    assert.equal(canPerform(admin, "content:create"), true);
    assert.equal(canPerform(admin, "content:update", { authorId: "other-user" }), true);
    assert.equal(canPerform(admin, "content:delete", { authorId: "other-user" }), true);
    assert.equal(canPerform(admin, "term:create"), true);
    assert.equal(canPerform(admin, "term:update"), true);
    assert.equal(canPerform(admin, "term:delete"), true);
    assert.equal(canPerform(admin, "media:upload"), true);
    assert.equal(canPerform(admin, "media:update"), true);
    assert.equal(canPerform(admin, "media:delete"), true);
    assert.equal(canPerform(admin, "media:link-terms"), true);
  });

  it("grants editor full CRUD and linking across contents, terms, and media", () => {
    assert.equal(canPerform(editor, "content:read"), true);
    assert.equal(canPerform(editor, "content:create"), true);
    assert.equal(canPerform(editor, "content:update", { authorId: "other-user" }), true);
    assert.equal(canPerform(editor, "content:delete", { authorId: "other-user" }), true);
    assert.equal(canPerform(editor, "term:create"), true);
    assert.equal(canPerform(editor, "term:update"), true);
    assert.equal(canPerform(editor, "term:delete"), true);
    assert.equal(canPerform(editor, "media:upload"), true);
    assert.equal(canPerform(editor, "media:update"), true);
    assert.equal(canPerform(editor, "media:delete"), true);
    assert.equal(canPerform(editor, "media:link-terms"), true);
  });

  it("restricts author to reading all, uploading media, and mutating/linking own content only", () => {
    assert.equal(canPerform(author, "content:read"), true);
    assert.equal(canPerform(author, "term:read"), true);
    assert.equal(canPerform(author, "media:read"), true);
    assert.equal(canPerform(author, "content:create"), true);
    assert.equal(canPerform(author, "media:upload"), true);

    // Own content allowed
    assert.equal(canPerform(author, "content:update", { authorId: author.id }), true);
    assert.equal(canPerform(author, "content:delete", { authorId: author.id }), true);
    assert.equal(canPerform(author, "content:link-terms", { authorId: author.id }), true);
    assert.equal(canPerform(author, "content:link-media", { authorId: author.id }), true);

    // Other user's content denied
    assert.equal(canPerform(author, "content:update", { authorId: "other-user" }), false);
    assert.equal(canPerform(author, "content:delete", { authorId: "other-user" }), false);
    assert.equal(canPerform(author, "content:link-terms", { authorId: "other-user" }), false);
    assert.equal(canPerform(author, "content:link-media", { authorId: "other-user" }), false);

    // Missing owner denied for own-scoped actions
    assert.equal(canPerform(author, "content:update"), false);
    assert.equal(canPerform(author, "content:delete"), false);

    // Term mutations & media update/delete/link-terms denied
    assert.equal(canPerform(author, "term:create"), false);
    assert.equal(canPerform(author, "term:update"), false);
    assert.equal(canPerform(author, "term:delete"), false);
    assert.equal(canPerform(author, "media:update"), false);
    assert.equal(canPerform(author, "media:delete"), false);
    assert.equal(canPerform(author, "media:link-terms"), false);
  });

  it("denies all permissions for unknown roles", () => {
    assert.deepEqual(getRolePermissions("guest"), []);
    assert.equal(canPerform(unknown, "content:read"), false);
  });
});

describe("ADMIN_HOOKS typed map", () => {
  it("defines all SPEC-002 §11.6 Auth, Term, Media, and Content hooks with correct kind", () => {
    assert.equal(ADMIN_HOOKS.authLoggedIn.name, "auth.loggedIn");
    assert.equal(ADMIN_HOOKS.authLoggedIn.kind, "event");
    assert.equal(ADMIN_HOOKS.authLoggedOut.name, "auth.loggedOut");
    assert.equal(ADMIN_HOOKS.authLoggedOut.kind, "event");

    assert.equal(ADMIN_HOOKS.termBeforeSave.name, "term.beforeSave");
    assert.equal(ADMIN_HOOKS.termBeforeSave.kind, "filter");
    assert.equal(ADMIN_HOOKS.termCreated.kind, "event");
    assert.equal(ADMIN_HOOKS.termUpdated.kind, "event");
    assert.equal(ADMIN_HOOKS.termDeleted.kind, "event");

    assert.equal(ADMIN_HOOKS.mediaBeforeUpload.name, "media.beforeUpload");
    assert.equal(ADMIN_HOOKS.mediaBeforeUpload.kind, "filter");
    assert.equal(ADMIN_HOOKS.mediaUploaded.kind, "event");
    assert.equal(ADMIN_HOOKS.mediaDeleted.kind, "event");

    assert.equal(ADMIN_HOOKS.contentBodyHtml.name, "content.bodyHtml");
    assert.equal(ADMIN_HOOKS.contentBodyHtml.kind, "filter");
    assert.equal(ADMIN_HOOKS.contentBeforeCreate.kind, "filter");
    assert.equal(ADMIN_HOOKS.contentBeforeUpdate.kind, "filter");
    assert.equal(ADMIN_HOOKS.contentCreated.kind, "event");
    assert.equal(ADMIN_HOOKS.contentUpdated.kind, "event");
    assert.equal(ADMIN_HOOKS.contentDeleted.kind, "event");
  });
});
