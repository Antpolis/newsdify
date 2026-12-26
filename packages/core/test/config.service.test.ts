import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConfigService } from "../src/service/config.service.ts";

function createMockDb(rowsByNamespace: Record<string, Record<string, unknown>>) {
  return {
    select() {
      return {
        from() {
          return {
            where(condition: unknown) {
              return {
                async limit() {
                  const params = (condition as { queryChunks?: Array<{ value?: unknown }> })
                    ?.queryChunks;
                  const ns = params
                    ?.map((c) => (typeof c === "object" && c && "value" in c ? c.value : undefined))
                    .find((v) => typeof v === "string" && v in rowsByNamespace);
                  if (typeof ns === "string" && rowsByNamespace[ns]) {
                    return [{ data: rowsByNamespace[ns] }];
                  }
                  return [];
                }
              };
            }
          };
        }
      };
    }
  } as never;
}

describe("ConfigService", () => {
  it("resolves precedence: db > const > env", async () => {
    const svc = new ConfigService({
      db: createMockDb({
        security: { salt: "from-db" }
      }),
      defaults: {
        security: {
          salt: "from-const",
          timeout: 30
        }
      },
      env: {
        SECURITY_SALT: "from-env",
        SECURITY_TIMEOUT: "60",
        SECURITY_API_URL: "https://example.com"
      }
    });

    assert.equal(await svc.get("security", "salt"), "from-db");
    assert.equal(await svc.get("security", "timeout"), 30);
    assert.equal(await svc.get("security", "apiUrl"), undefined);
    assert.equal(
      await svc.get("security", "api_url"),
      "https://example.com"
    );
    assert.equal(
      await svc.get("security", "salt", { envKey: "CUSTOM_SALT" }),
      "from-db"
    );
    assert.equal(
      await svc.get("security", "missing", { envKey: "SECURITY_API_URL" }),
      "https://example.com"
    );
  });

  it("merges namespace defaults with db overrides", async () => {
    const svc = new ConfigService({
      db: createMockDb({
        site: { name: "DB Site" }
      }),
      defaults: {
        site: { name: "Default Site", lang: "en" }
      }
    });

    assert.deepEqual(await svc.getNamespace("site"), {
      name: "DB Site",
      lang: "en"
    });
  });
});
