import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { defineComponent, h } from "vue";
import { createWebsiteRuntime, RESERVED_CORE_PREFIXES } from "../src/runtime.js";
import type { DatabaseConnection } from "../src/db/client.js";
import type { DevThemeLoader } from "../src/interfaces/index.js";

function createMockDb(): DatabaseConnection {
  const makeQueryChain = (result: unknown) => {
    const chain: Record<string, unknown> = {
      from: () => chain,
      innerJoin: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      offset: () => chain,
      then: (resolve: (value: unknown) => void, reject: (reason?: unknown) => void) =>
        Promise.resolve(result).then(resolve, reject)
    };
    return chain;
  };

  return {
    db: {
      select: () => makeQueryChain([])
    } as unknown as DatabaseConnection["db"],
    ping: async () => true,
    close: async () => {}
  } as DatabaseConnection;
}

test("RESERVED_CORE_PREFIXES includes /api/auth", () => {
  assert.ok(RESERVED_CORE_PREFIXES.includes("/api/auth"));
});

test("/api/auth/me reaches AuthController and returns 401 JSON", async () => {
  const runtime = createWebsiteRuntime();
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/me`);
    assert.equal(res.status, 401);
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  } finally {
    await runtime.close();
  }
});

test("unknown /api/auth/unknown returns 404 JSON", async () => {
  const runtime = createWebsiteRuntime();
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/unknown`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
    const body = (await res.json()) as { error: string };
    assert.equal(body.error, "Not found");
  } finally {
    await runtime.close();
  }
});

test("createWebsiteRuntime with devThemeLoader renders HTTP 200 HTML for GET /", async () => {
  const HomeTemplate = defineComponent({
    name: "DevHome",
    render() {
      return h("h1", "Dev SSR Home");
    }
  });

  const devThemeLoader: DevThemeLoader = {
    id: "dev-test-theme",
    loadTheme: async () => ({
      templates: {
        home: HomeTemplate
      }
    })
  };

  const runtime = createWebsiteRuntime({
    db: createMockDb(),
    devThemeLoader
  });
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    const html = await res.text();
    assert.match(html, /Dev SSR Home/);
  } finally {
    await runtime.close();
  }
});

test("createWebsiteRuntime degrades gracefully to 500 HTML when devThemeLoader throws", async () => {
  const devThemeLoader: DevThemeLoader = {
    id: "broken-dev-theme",
    loadTheme: async () => {
      throw new Error("Simulated dev theme failure");
    }
  };

  const runtime = createWebsiteRuntime({
    db: createMockDb(),
    devThemeLoader
  });
  const server = await runtime.listen(0, "127.0.0.1");
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(res.status, 500);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    const html = await res.text();
    assert.match(html, /500/);
  } finally {
    await runtime.close();
  }
});
