import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AiNodeError,
  executeAiNode,
  type OpenAiClientLike
} from "../src/modules/workflow/engine/nodes/ai.node.ts";
import type { AiWorkflowNode, WorkflowRunContext } from "../src/modules/workflow/engine/types.ts";
import {
  fetchEmailUrls,
  isBlockedIp,
  MAX_EMAIL_URLS,
  MAX_URL_PAGE_BYTES,
  stripHtmlToText
} from "../src/modules/workflow/engine/url-fetcher.ts";

function makeAiNode(config: AiWorkflowNode["config"] = {}): AiWorkflowNode {
  return {
    id: "ai-1",
    type: "ai",
    position: { x: 100, y: 100 },
    config
  };
}

describe("url-fetcher (SSRF & caps)", () => {
  it("blocks private, loopback, link-local metadata, and IPv6 loopback IPs", () => {
    for (const ip of ["127.0.0.1", "169.254.169.254", "10.0.0.1", "::1"]) {
      assert.equal(isBlockedIp(ip), true, `Expected ${ip} to be blocked`);
    }
    assert.equal(isBlockedIp("93.184.216.34"), false);
  });

  it("rejects SSRF URLs before calling fetchUrlFn", async () => {
    let fetchCalls = 0;
    const result = await fetchEmailUrls(
      [
        "http://127.0.0.1/secret",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/internal",
        "http://[::1]/admin"
      ],
      {
        fetchUrlFn: async () => {
          fetchCalls += 1;
          return {
            buffer: Buffer.from("nope"),
            mimeType: "text/plain",
            finalUrl: "http://example.com"
          };
        }
      }
    );

    assert.equal(fetchCalls, 0);
    assert.equal(result.fetched.length, 0);
    assert.equal(result.errors.length, 4);
  });

  it("enforces max 5 URLs cap, passes 2 MB byte cap, and strips HTML", async () => {
    const urls = Array.from({ length: 8 }, (_, i) => `https://example.com/page-${i}`);
    const seenUrls: string[] = [];
    let seenMaxBytes = 0;

    const result = await fetchEmailUrls(urls, {
      fetchUrlFn: async (url, options) => {
        seenUrls.push(url);
        seenMaxBytes = options.maxBytes;
        return {
          buffer: Buffer.from(
            "<html><head><script>alert(1)</script></head><body><h1>Title</h1><p>Hello &amp; world</p></body></html>"
          ),
          mimeType: "text/html",
          finalUrl: url
        };
      }
    });

    assert.equal(seenUrls.length, MAX_EMAIL_URLS);
    assert.equal(seenMaxBytes, MAX_URL_PAGE_BYTES);
    assert.equal(result.fetched.length, MAX_EMAIL_URLS);
    assert.equal(result.fetched[0].text, "Title\n\nHello & world");
  });

  it("stripHtmlToText removes scripts, styles, and tags cleanly", () => {
    const text = stripHtmlToText(
      "<style>.a{color:red}</style><script>evil()</script><p>News <b>update</b>&nbsp;now</p>"
    );
    assert.equal(text, "News update now");
  });
});

describe("ai.node", () => {
  it("fails cleanly with OPENAI_NOT_CONFIGURED when API key secret is missing", async () => {
    const runContext: WorkflowRunContext = { email: { subject: "Tip" } };
    await assert.rejects(
      () =>
        executeAiNode(makeAiNode(), {
          secrets: {},
          runContext
        }),
      (err: unknown) =>
        err instanceof AiNodeError && err.code === "OPENAI_NOT_CONFIGURED"
    );
  });

  it("uses OpenAI Responses API web_search when enabled and supported", async () => {
    const runContext: WorkflowRunContext = {
      email: {
        subject: "Local summit",
        bodyText: "Research the summit",
        urls: ["https://example.com/summit"]
      }
    };

    let responsesCalled = false;
    let chatCalled = false;
    const mockClient: OpenAiClientLike = {
      responses: {
        async create(params) {
          responsesCalled = true;
          assert.deepEqual(params.tools, [{ type: "web_search" }]);
          return {
            output_text: JSON.stringify({
              summary: "Summit summary",
              references: ["https://example.com/summit", "javascript:alert(1)"],
              suggestedTitle: "Summit Opens Today",
              draftBody: "Full draft text",
              tags: ["summit", "local"],
              category: "news",
              confidence: 0.92
            })
          };
        }
      },
      chat: {
        completions: {
          async create() {
            chatCalled = true;
            return { choices: [] };
          }
        }
      }
    };

    const result = await executeAiNode(
      makeAiNode({ enableWebSearch: true, generateDraft: true }),
      {
        secrets: { NEWSDIFY_SECRET_OPENAI_API_KEY: "sk-test" },
        runContext,
        openAiClient: mockClient,
        urlFetcher: async () => ({
          fetched: [
            {
              url: "https://example.com/summit",
              finalUrl: "https://example.com/summit",
              contentType: "text/html",
              text: "Summit opens Monday",
              truncated: false
            }
          ],
          errors: []
        })
      }
    );

    assert.equal(responsesCalled, true);
    assert.equal(chatCalled, false);
    assert.equal(result.usedWebSearch, true);
    assert.equal(result.fellBackFromWebSearch, false);
    assert.deepEqual(runContext.ai, {
      summary: "Summit summary",
      references: ["https://example.com/summit"],
      suggestedTitle: "Summit Opens Today",
      draftBody: "Full draft text",
      tags: ["summit", "local"],
      category: "news",
      confidence: 0.92
    });
  });

  it("logs workflow.ai.web_search_fallback and falls back to Chat Completions when endpoint rejects web_search", async () => {
    const runContext: WorkflowRunContext = {
      email: { subject: "Custom provider", bodyText: "Check link" }
    };
    const warnings: string[] = [];

    const mockClient: OpenAiClientLike = {
      responses: {
        async create() {
          throw new Error("web_search tool not supported on this endpoint");
        }
      },
      chat: {
        completions: {
          async create() {
            return {
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      summary: "Fallback summary",
                      references: ["https://example.com/source"],
                      suggestedTitle: "Fallback Title",
                      draftBody: "Should be omitted because generateDraft is false",
                      tags: ["fallback"],
                      confidence: 1.5
                    })
                  }
                }
              ]
            };
          }
        }
      }
    };

    const result = await executeAiNode(
      makeAiNode({ enableWebSearch: true, generateDraft: false }),
      {
        secrets: {
          NEWSDIFY_SECRET_OPENAI_API_KEY: "sk-custom",
          NEWSDIFY_SECRET_OPENAI_BASE_URL: "https://custom.example/v1",
          NEWSDIFY_SECRET_OPENAI_MODEL: "custom-model"
        },
        runContext,
        openAiClient: mockClient,
        urlFetcher: async () => ({ fetched: [], errors: [] }),
        logger: {
          warn(message) {
            warnings.push(message);
          }
        }
      }
    );

    assert.equal(result.usedWebSearch, false);
    assert.equal(result.fellBackFromWebSearch, true);
    assert.deepEqual(warnings, ["workflow.ai.web_search_fallback"]);
    assert.equal(runContext.ai?.draftBody, undefined);
    assert.equal(runContext.ai?.confidence, 1);
    assert.equal(runContext.ai?.summary, "Fallback summary");
  });
});
