import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkflowAuditLogDto, WorkflowReferenceDto } from "../src/dto/workflow.dto.ts";
import type {
  WorkflowDefinitionDto,
  WorkflowRunDto,
  WorkflowRunStepDto
} from "../src/dto/workflow-engine.dto.ts";
import type { CoreModuleContext } from "../src/interfaces/index.ts";
import { validateWorkflowGraph } from "../src/modules/workflow/engine/validator.ts";
import { ingestImapAttachments } from "../src/modules/workflow/engine/imap-attachments.ts";
import {
  runImapPollTick,
  type ImapMailboxClient
} from "../src/modules/workflow/engine/imap-poller.ts";
import {
  executeAiNode,
  type OpenAiClientLike
} from "../src/modules/workflow/engine/nodes/ai.node.ts";
import {
  executeCreateArticleNode,
  type CreateDraftContentInput
} from "../src/modules/workflow/engine/nodes/create-article.node.ts";
import { executeDecisionNode } from "../src/modules/workflow/engine/nodes/decision.node.ts";
import {
  applyTriageAction,
  executeTriageNode,
  TriageActionError
} from "../src/modules/workflow/engine/nodes/triage.node.ts";
import {
  executeWorkflowRun,
  retryFailedWorkflowRun,
  type WorkflowRunnerLogger
} from "../src/modules/workflow/engine/runner.ts";
import {
  cloneWorkflowTemplate,
  WORKFLOW_TEMPLATES
} from "../src/modules/workflow/engine/templates.ts";
import type {
  AiWorkflowNode,
  CreateArticleWorkflowNode,
  DecisionWorkflowNode,
  TriageWorkflowNode,
  WorkflowGraph,
  WorkflowRunContext
} from "../src/modules/workflow/engine/types.ts";
import { fetchEmailUrls, isBlockedIp } from "../src/modules/workflow/engine/url-fetcher.ts";
import { runWorkflowExecutionTick } from "../src/modules/workflow/engine/worker.ts";
import type { AppendWorkflowAuditLogInput } from "../src/repo/workflow-audit-log.repo.ts";
import type { CreateWorkflowReferenceInput } from "../src/repo/workflow-reference.repo.ts";

function createInMemoryRunStore(initialRuns: WorkflowRunDto[] = []) {
  const runs = new Map<string, WorkflowRunDto>(
    initialRuns.map((r) => [r.id, structuredClone(r)])
  );
  const steps: WorkflowRunStepDto[] = [];
  let runSeq = initialRuns.length;
  let stepSeq = 0;

  const runRepo = {
    async create(input: {
      definitionId: string;
      definitionVersion: number;
      graphSnapshot: Record<string, unknown>;
      triggerSource: "imap" | "manual";
      dedupeKey: string | null;
      status?: WorkflowRunDto["status"];
      currentNodeId?: string | null;
      context?: Record<string, unknown>;
    }): Promise<WorkflowRunDto | null> {
      if (input.dedupeKey) {
        for (const existing of runs.values()) {
          if (existing.dedupeKey === input.dedupeKey) {
            return null;
          }
        }
      }
      runSeq += 1;
      const now = new Date().toISOString();
      const run: WorkflowRunDto = {
        id: `run-${runSeq}`,
        definitionId: input.definitionId,
        definitionVersion: input.definitionVersion,
        graphSnapshot: structuredClone(input.graphSnapshot),
        triggerSource: input.triggerSource,
        dedupeKey: input.dedupeKey,
        status: input.status ?? "pending",
        currentNodeId: input.currentNodeId ?? null,
        context: structuredClone(input.context ?? {}),
        contentId: null,
        assignedTo: null,
        stepCount: 0,
        lastError: null,
        createdAt: now,
        updatedAt: now,
        completedAt: null
      };
      runs.set(run.id, run);
      return structuredClone(run);
    },
    async getById(id: string): Promise<WorkflowRunDto | null> {
      const found = runs.get(id);
      return found ? structuredClone(found) : null;
    },
    async claimNextPending(): Promise<WorkflowRunDto | null> {
      for (const run of runs.values()) {
        if (run.status === "pending") {
          run.status = "running";
          run.updatedAt = new Date().toISOString();
          return structuredClone(run);
        }
      }
      return null;
    },
    async updateState(
      id: string,
      input: Partial<{
        status: WorkflowRunDto["status"];
        currentNodeId: string | null;
        context: Record<string, unknown>;
        stepCount: number;
        contentId: string | null;
        assignedTo: string | null;
        lastError: string | null;
        completedAt: Date | null;
      }>
    ): Promise<WorkflowRunDto | null> {
      const run = runs.get(id);
      if (!run) return null;
      if (input.status !== undefined) run.status = input.status;
      if (input.currentNodeId !== undefined) run.currentNodeId = input.currentNodeId;
      if (input.context !== undefined) run.context = structuredClone(input.context);
      if (input.stepCount !== undefined) run.stepCount = input.stepCount;
      if (input.contentId !== undefined) run.contentId = input.contentId;
      if (input.assignedTo !== undefined) run.assignedTo = input.assignedTo;
      if (input.lastError !== undefined) run.lastError = input.lastError;
      if (input.completedAt !== undefined) {
        run.completedAt = input.completedAt ? input.completedAt.toISOString() : null;
      }
      run.updatedAt = new Date().toISOString();
      return structuredClone(run);
    }
  };

  const stepRepo = {
    async create(input: {
      runId: string;
      nodeId: string;
      nodeType: WorkflowRunStepDto["nodeType"];
      status?: WorkflowRunStepDto["status"];
      input?: Record<string, unknown>;
      output?: Record<string, unknown>;
      error?: string | null;
      actorId?: string | null;
      startedAt?: Date;
    }): Promise<WorkflowRunStepDto> {
      stepSeq += 1;
      const step: WorkflowRunStepDto = {
        id: `step-${stepSeq}`,
        runId: input.runId,
        nodeId: input.nodeId,
        nodeType: input.nodeType,
        status: input.status ?? "running",
        input: structuredClone(input.input ?? {}),
        output: structuredClone(input.output ?? {}),
        error: input.error ?? null,
        actorId: input.actorId ?? null,
        startedAt: (input.startedAt ?? new Date()).toISOString(),
        completedAt: null
      };
      steps.push(step);
      return structuredClone(step);
    },
    async completeStep(
      id: string,
      output: Record<string, unknown>,
      completedAt: Date = new Date()
    ): Promise<WorkflowRunStepDto | null> {
      const step = steps.find((s) => s.id === id);
      if (!step) return null;
      step.status = "completed";
      step.output = structuredClone(output);
      step.error = null;
      step.completedAt = completedAt.toISOString();
      return structuredClone(step);
    },
    async failStep(
      id: string,
      error: string,
      output: Record<string, unknown> = {},
      completedAt: Date = new Date()
    ): Promise<WorkflowRunStepDto | null> {
      const step = steps.find((s) => s.id === id);
      if (!step) return null;
      step.status = "failed";
      step.error = error;
      step.output = structuredClone(output);
      step.completedAt = completedAt.toISOString();
      return structuredClone(step);
    }
  };

  return { runs, steps, runRepo, stepRepo };
}

function createMockLogger() {
  const logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
  const logger: WorkflowRunnerLogger = {
    info: (message, meta) => logs.push({ level: "info", message, meta }),
    warn: (message, meta) => logs.push({ level: "warn", message, meta }),
    error: (message, meta) => logs.push({ level: "error", message, meta })
  };
  return { logs, logger };
}

function buildRawEmail(params: {
  messageId: string;
  from: string;
  to: string;
  deliveredTo?: string;
  subject: string;
  body: string;
}): Buffer {
  const lines = [
    `Message-ID: <${params.messageId}>`,
    `From: ${params.from}`,
    `To: ${params.to}`,
    ...(params.deliveredTo ? [`Delivered-To: ${params.deliveredTo}`] : []),
    `Subject: ${params.subject}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    params.body
  ];
  return Buffer.from(lines.join("\r\n"), "utf8");
}

function createFakeImapClient(messages: Array<{ uid: number; source: Buffer }>) {
  const flagged: Array<{ uid: number; flags: string[] }> = [];
  const moved: Array<{ uid: number; destination: string }> = [];

  const client: ImapMailboxClient = {
    connect: async () => {},
    logout: async () => {},
    close: () => {},
    getMailboxLock: async () => ({
      release: () => {}
    }),
    search: async () => messages.map((m) => m.uid),
    fetchOne: async (uid: number) => messages.find((m) => m.uid === uid) ?? false,
    fetch: async function* () {
      for (const msg of messages) {
        yield msg;
      }
    },
    messageFlagsAdd: async (uid: number, flags: string[]) => {
      flagged.push({ uid, flags });
    },
    messageMove: async (uid: number, destination: string) => {
      moved.push({ uid, destination });
    }
  };

  return { client, flagged, moved };
}

describe("SPEC-014 workflow engine end-to-end QA suite", () => {
  it("AC-01: clones all 3 built-in templates, preserves { x, y } positions, and rejects cyclic/invalid DAGs", () => {
    assert.equal(WORKFLOW_TEMPLATES.length, 3);

    for (const template of WORKFLOW_TEMPLATES) {
      const cloned = cloneWorkflowTemplate(template.slug);
      assert.ok(cloned, `Expected template ${template.slug} to clone`);
      // Customize node positions as Vue Flow drag-and-drop does
      const customized: WorkflowGraph = {
        ...cloned,
        nodes: cloned.nodes.map((node, idx) => ({
          ...node,
          position: { x: 100 + idx * 240, y: 200 + idx * 40 }
        }))
      };
      const result = validateWorkflowGraph(customized);
      assert.equal(result.valid, true, `Expected customized ${template.slug} to be valid`);
      assert.equal(customized.nodes[0].position.x, 100);
      assert.equal(customized.nodes[0].position.y, 200);
    }

    // Reject cyclic DAG
    const cyclicGraph: WorkflowGraph = {
      entryNodeId: "n1",
      nodes: [
        { id: "n1", type: "input", position: { x: 0, y: 0 }, config: {} },
        { id: "n2", type: "ai", position: { x: 100, y: 0 }, config: {} },
        { id: "n3", type: "triage", position: { x: 200, y: 0 }, config: {} }
      ],
      edges: [
        { id: "e1", source: "n1", target: "n2" },
        { id: "e2", source: "n2", target: "n3" },
        { id: "e3", source: "n3", target: "n2" }
      ]
    };
    const cyclicResult = validateWorkflowGraph(cyclicGraph);
    assert.equal(cyclicResult.valid, false);

    // Reject multiple input nodes
    const multiInputGraph: WorkflowGraph = {
      entryNodeId: "n1",
      nodes: [
        { id: "n1", type: "input", position: { x: 0, y: 0 }, config: {} },
        { id: "n2", type: "input", position: { x: 100, y: 0 }, config: {} }
      ],
      edges: []
    };
    assert.equal(validateWorkflowGraph(multiInputGraph).valid, false);
  });

  it("AC-02 & AC-03: IMAP intake routes by recipient, enforces dedupe_key idempotency, processes attachments, and marks \\Seen + processedFolder", async () => {
    const definitions: WorkflowDefinitionDto[] = [
      {
        id: "def-news",
        slug: "news-intake",
        name: "News Intake",
        description: "",
        isTemplate: false,
        enabled: true,
        version: 1,
        graph: {
          entryNodeId: "input-1",
          nodes: [
            {
              id: "input-1",
              type: "input",
              position: { x: 0, y: 0 },
              config: {
                recipientAddresses: ["news@example.com"],
                senderAllowlist: ["@trusted.org"],
                processedFolder: "Processed",
                contentType: "article"
              }
            }
          ],
          edges: []
        },
        createdBy: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    ];

    const emailA = buildRawEmail({
      messageId: "msg-e2e-1",
      from: "reporter@trusted.org",
      to: "news@example.com",
      subject: "Major policy announcement",
      body: "See details at https://example.com/policy"
    });
    const emailUntrusted = buildRawEmail({
      messageId: "msg-e2e-untrusted",
      from: "spam@evil.example",
      to: "news@example.com",
      subject: "Spam",
      body: "Buy now"
    });

    const { runs, runRepo } = createInMemoryRunStore();
    const { logger } = createMockLogger();
    const { client, flagged, moved } = createFakeImapClient([
      { uid: 10, source: emailA },
      { uid: 11, source: emailUntrusted }
    ]);

    const ctx = {
      isEnabled: () => true,
      secrets: new Map([
        ["NEWSDIFY_SECRET_IMAP_HOST", "imap.example.com"],
        ["NEWSDIFY_SECRET_IMAP_PORT", "993"],
        ["NEWSDIFY_SECRET_IMAP_USER", "bot@example.com"],
        ["NEWSDIFY_SECRET_IMAP_PASS", "super-secret-imap-pass"]
      ]),
      logger,
      onClose: () => {}
    } as unknown as CoreModuleContext;

    const firstTick = await runImapPollTick({
      ctx,
      definitions: {
        listEnabled: async () => definitions
      } as never,
      runs: {
        findByDedupeKey: async (key: string) => {
          for (const r of runs.values()) {
            if (r.dedupeKey === key) return r;
          }
          return null;
        },
        create: async (input: Record<string, unknown>) =>
          runRepo.create({
            definitionId: input.definitionId as string,
            definitionVersion: input.definitionVersion as number,
            graphSnapshot: input.graphSnapshot as Record<string, unknown>,
            triggerSource: "imap",
            dedupeKey: (input.dedupeKey as string | null) ?? null,
            status: "pending",
            context: (input.context as Record<string, unknown>) ?? {}
          })
      } as never,
      createClient: () => client,
      advisoryLock: {
        tryLock: async () => true,
        unlock: async () => {}
      }
    });

    assert.equal(firstTick.ingested, 1);
    assert.equal(firstTick.untrusted, 1);
    assert.equal(moved.length, 1);
    assert.equal(moved[0].destination, "Processed");

    // Re-polling the same messageId must be idempotent (dedupe_key)
    const { client: client2 } = createFakeImapClient([{ uid: 10, source: emailA }]);
    const secondTick = await runImapPollTick({
      ctx,
      definitions: { listEnabled: async () => definitions } as never,
      runs: {
        findByDedupeKey: async (key: string) => {
          for (const r of runs.values()) {
            if (r.dedupeKey === key) return r;
          }
          return null;
        },
        create: async (input: Record<string, unknown>) =>
          runRepo.create({
            definitionId: input.definitionId as string,
            definitionVersion: input.definitionVersion as number,
            graphSnapshot: input.graphSnapshot as Record<string, unknown>,
            triggerSource: "imap",
            dedupeKey: (input.dedupeKey as string | null) ?? null,
            status: "pending",
            context: (input.context as Record<string, unknown>) ?? {}
          })
      } as never,
      createClient: () => client2,
      advisoryLock: {
        tryLock: async () => true,
        unlock: async () => {}
      }
    });
    assert.equal(secondTick.ingested, 0);
    assert.equal(secondTick.duplicates, 1);

    // Attachment validation: valid JPEG uploaded, unsupported .exe skipped
    const attachmentResult = await ingestImapAttachments({
      ctx,
      runId: "run-1",
      definitionId: "def-news",
      parsed: {
        attachments: [
          {
            filename: "hero.jpg",
            contentType: "image/jpeg",
            content: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
          },
          {
            filename: "malware.exe",
            contentType: "application/x-msdownload",
            content: Buffer.from("MZ")
          }
        ]
      } as never,
      uploadMedia: async () => ({ id: "media-e2e-1" })
    });
    assert.equal(attachmentResult.attachments.length, 1);
    assert.equal(attachmentResult.attachments[0].mediaId, "media-e2e-1");
    assert.equal(attachmentResult.skippedAttachments.length, 1);
    assert.equal(attachmentResult.skippedAttachments[0].filename, "malware.exe");
  });

  it("AC-04: AI node supports web_search, SSRF-safe URL-fetch fallback, private IP block, and generateDraft toggle", async () => {
    assert.equal(isBlockedIp("127.0.0.1"), true);
    assert.equal(isBlockedIp("169.254.169.254"), true);
    assert.equal(isBlockedIp("10.0.0.5"), true);
    assert.equal(isBlockedIp("::1"), true);

    let fetchCalls = 0;
    const ssrfResult = await fetchEmailUrls(["http://127.0.0.1/admin", "http://169.254.169.254/"], {
      fetchUrlFn: async () => {
        fetchCalls += 1;
        return { buffer: Buffer.from("x"), mimeType: "text/plain", finalUrl: "http://example.com" };
      }
    });
    assert.equal(fetchCalls, 0);
    assert.equal(ssrfResult.errors.length, 2);

    // web_search path with generateDraft: true
    const ctxWebSearch: WorkflowRunContext = {
      email: { subject: "Tech Summit", bodyText: "Write summary", urls: ["https://example.com/s"] }
    };
    const webSearchClient: OpenAiClientLike = {
      responses: {
        async create() {
          return {
            output_text: JSON.stringify({
              summary: "Summit highlights",
              references: ["https://example.com/s"],
              suggestedTitle: "Tech Summit Highlights",
              draftBody: "Full AI draft",
              confidence: 0.94
            })
          };
        }
      },
      chat: { completions: { async create() { return { choices: [] }; } } }
    };
    const aiNodeDraft: AiWorkflowNode = {
      id: "ai-1",
      type: "ai",
      position: { x: 0, y: 0 },
      config: { enableWebSearch: true, generateDraft: true }
    };
    const res1 = await executeAiNode(aiNodeDraft, {
      secrets: { NEWSDIFY_SECRET_OPENAI_API_KEY: "sk-test-secret" },
      runContext: ctxWebSearch,
      openAiClient: webSearchClient,
      urlFetcher: async () => ({ fetched: [], errors: [] })
    });
    assert.equal(res1.usedWebSearch, true);
    assert.equal(ctxWebSearch.ai?.draftBody, "Full AI draft");

    // Fallback path with generateDraft: false
    const ctxFallback: WorkflowRunContext = {
      email: { subject: "Local event", bodyText: "Research only" }
    };
    const fallbackClient: OpenAiClientLike = {
      responses: {
        async create() {
          throw new Error("web_search unsupported");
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
                      summary: "Event research",
                      references: ["https://example.com/event"],
                      draftBody: "Should be dropped",
                      confidence: 0.6
                    })
                  }
                }
              ]
            };
          }
        }
      }
    };
    const aiNodeNoDraft: AiWorkflowNode = {
      id: "ai-2",
      type: "ai",
      position: { x: 0, y: 0 },
      config: { enableWebSearch: true, generateDraft: false }
    };
    const res2 = await executeAiNode(aiNodeNoDraft, {
      secrets: {
        NEWSDIFY_SECRET_OPENAI_API_KEY: "sk-test-secret",
        NEWSDIFY_SECRET_OPENAI_BASE_URL: "https://custom.llm/v1"
      },
      runContext: ctxFallback,
      openAiClient: fallbackClient,
      urlFetcher: async () => ({ fetched: [], errors: [] })
    });
    assert.equal(res2.fellBackFromWebSearch, true);
    assert.equal(ctxFallback.ai?.draftBody, undefined);
    assert.equal(ctxFallback.ai?.summary, "Event research");
  });

  it("AC-05 & AC-06: decision branching, triage RBAC/pause/resume, create_article draft + references + audit log", async () => {
    const graph: WorkflowGraph = {
      entryNodeId: "n-input",
      nodes: [
        { id: "n-input", type: "input", position: { x: 0, y: 0 }, config: {} },
        {
          id: "n-decision",
          type: "decision",
          position: { x: 200, y: 0 },
          config: {
            rules: [{ field: "ai.confidence", operator: "gt", value: 0.85, branchKey: "high" }]
          }
        },
        {
          id: "n-triage",
          type: "triage",
          position: { x: 400, y: 120 },
          config: { allowedRoles: ["admin", "editor", "author"] }
        },
        {
          id: "n-create",
          type: "create_article",
          position: { x: 640, y: 0 },
          config: { contentType: "article" }
        }
      ],
      edges: [
        { id: "e1", source: "n-input", target: "n-decision" },
        { id: "e2", source: "n-decision", target: "n-create", branchKey: "high" },
        { id: "e3", source: "n-decision", target: "n-triage", branchKey: "default" },
        { id: "e4", source: "n-triage", target: "n-create" }
      ]
    };

    const createdContents: CreateDraftContentInput[] = [];
    const createdReferences: CreateWorkflowReferenceInput[] = [];
    const auditLogs: AppendWorkflowAuditLogInput[] = [];

    const createDeps = {
      contentService: {
        async create(input: CreateDraftContentInput) {
          createdContents.push(input);
          return { id: `content-${createdContents.length}`, type: input.type, title: input.title, status: input.status };
        }
      },
      referenceRepo: {
        async create(input: CreateWorkflowReferenceInput): Promise<WorkflowReferenceDto> {
          createdReferences.push(input);
          return {
            id: `ref-${createdReferences.length}`,
            contentId: input.contentId,
            kind: input.kind,
            url: input.url ?? null,
            mediaId: input.mediaId ?? null,
            title: input.title,
            note: input.note ?? "",
            source: "manual",
            createdBy: input.createdBy ?? null,
            createdAt: new Date().toISOString()
          };
        }
      },
      auditStore: {
        async append(input: AppendWorkflowAuditLogInput): Promise<WorkflowAuditLogDto> {
          auditLogs.push(input);
          return {
            id: `audit-${auditLogs.length}`,
            contentId: input.contentId,
            actorType: input.actorType,
            actorId: input.actorId ?? null,
            action: input.action,
            fromStatus: input.fromStatus ?? null,
            toStatus: input.toStatus ?? null,
            metadata: input.metadata ?? {},
            createdAt: new Date().toISOString()
          };
        }
      }
    };

    const handlers = {
      decision: async ({ node, context }: { node: DecisionWorkflowNode; context: WorkflowRunContext }) =>
        executeDecisionNode({ node, context }),
      triage: async ({ node }: { node: TriageWorkflowNode }) => executeTriageNode({ node }),
      create_article: async ({
        node,
        run,
        context
      }: {
        node: CreateArticleWorkflowNode;
        run: WorkflowRunDto;
        context: WorkflowRunContext;
      }) => {
        const res = await executeCreateArticleNode(node, { id: run.id, assignedTo: run.assignedTo, context }, createDeps);
        return {
          kind: "complete" as const,
          output: { contentId: res.contentId },
          contextPatch: { contentId: res.contentId }
        };
      }
    };

    // Branch 1: high confidence -> create_article directly
    const now = new Date().toISOString();
    const highRun: WorkflowRunDto = {
      id: "run-high",
      definitionId: "def-1",
      definitionVersion: 1,
      graphSnapshot: graph as unknown as Record<string, unknown>,
      triggerSource: "imap",
      dedupeKey: "imap:high-1",
      status: "pending",
      currentNodeId: null,
      context: {
        email: { subject: "High Confidence", bodyText: "Body" },
        ai: { confidence: 0.95, suggestedTitle: "Auto Headline", references: ["https://example.com/a"] },
        attachments: [{ mediaId: "media-1", filename: "photo.jpg" }]
      },
      contentId: null,
      assignedTo: null,
      stepCount: 0,
      lastError: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null
    };

    // Branch 2: default confidence -> triage pause -> author self-claim -> approve -> create_article
    const triageRun: WorkflowRunDto = {
      ...structuredClone(highRun),
      id: "run-triage",
      dedupeKey: "imap:triage-1",
      context: {
        email: { subject: "Needs Review", bodyText: "Body" },
        ai: { confidence: 0.4, suggestedTitle: "Pending Headline", references: ["https://example.com/b"] }
      }
    };

    const store = createInMemoryRunStore([highRun, triageRun]);
    const { logger } = createMockLogger();

    const completedHigh = await executeWorkflowRun("run-high", {
      runRepo: store.runRepo,
      stepRepo: store.stepRepo,
      logger,
      handlers
    });
    assert.equal(completedHigh?.status, "completed");
    assert.equal(createdContents[0].status, "draft");
    assert.ok(createdReferences.some((r) => r.kind === "url" && r.url === "https://example.com/a"));
    assert.ok(createdReferences.some((r) => r.kind === "media" && r.mediaId === "media-1"));
    assert.equal(auditLogs.length, 1);

    const paused = await executeWorkflowRun("run-triage", {
      runRepo: store.runRepo,
      stepRepo: store.stepRepo,
      logger,
      handlers
    });
    assert.equal(paused?.status, "waiting_triage");

    // Author can self-claim because allowedRoles includes "author"
    const claimed = await applyTriageAction(
      "run-triage",
      { id: "author-1", role: "author" },
      { type: "claim" },
      store
    );
    assert.equal(claimed.assignedTo, "author-1");

    // Approve resumes to pending -> create_article
    const approved = await applyTriageAction(
      "run-triage",
      { id: "author-1", role: "author" },
      { type: "approve", title: "Approved Headline" },
      store
    );
    assert.equal(approved.status, "pending");

    const resumed = await executeWorkflowRun("run-triage", {
      runRepo: store.runRepo,
      stepRepo: store.stepRepo,
      logger,
      handlers
    });
    assert.equal(resumed?.status, "completed");
    assert.equal(createdContents.length, 2);
    assert.equal(createdContents[1].title, "Approved Headline");
    assert.equal(createdContents[1].status, "draft");

    // Disallowed role rejected on default allowedRoles (admin/editor only)
    const defaultTriageGraph: WorkflowGraph = {
      entryNodeId: "t-1",
      nodes: [{ id: "t-1", type: "triage", position: { x: 0, y: 0 }, config: {} }],
      edges: []
    };
    const restrictedStore = createInMemoryRunStore([
      {
        ...structuredClone(triageRun),
        id: "run-restricted",
        graphSnapshot: defaultTriageGraph as unknown as Record<string, unknown>,
        status: "waiting_triage",
        currentNodeId: "t-1"
      }
    ]);
    await assert.rejects(
      () => applyTriageAction("run-restricted", { id: "author-2", role: "author" }, { type: "claim" }, restrictedStore),
      (err: unknown) => err instanceof TriageActionError && err.statusCode === 403
    );
  });

  it("AC-07: retries from failed node without re-ingesting email and preserves graphSnapshot isolation", async () => {
    const originalGraph: WorkflowGraph = {
      entryNodeId: "n-input",
      nodes: [
        { id: "n-input", type: "input", position: { x: 0, y: 0 }, config: {} },
        { id: "n-ai", type: "ai", position: { x: 100, y: 0 }, config: {} },
        { id: "n-end", type: "create_article", position: { x: 200, y: 0 }, config: {} }
      ],
      edges: [
        { id: "e1", source: "n-input", target: "n-ai" },
        { id: "e2", source: "n-ai", target: "n-end" }
      ]
    };

    const run: WorkflowRunDto = {
      id: "run-retry",
      definitionId: "def-1",
      definitionVersion: 1,
      graphSnapshot: structuredClone(originalGraph) as unknown as Record<string, unknown>,
      triggerSource: "imap",
      dedupeKey: "imap:retry-1",
      status: "pending",
      currentNodeId: null,
      context: { email: { subject: "Retry Me" } },
      contentId: null,
      assignedTo: null,
      stepCount: 0,
      lastError: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      completedAt: null
    };

    const store = createInMemoryRunStore([run]);
    const { logger } = createMockLogger();
    let inputCalls = 0;
    let aiAttempts = 0;

    const failed = await executeWorkflowRun("run-retry", {
      runRepo: store.runRepo,
      stepRepo: store.stepRepo,
      logger,
      handlers: {
        input: async () => {
          inputCalls += 1;
          return { kind: "continue" };
        },
        ai: async () => {
          aiAttempts += 1;
          if (aiAttempts === 1) throw new Error("Transient OpenAI 502");
          return { kind: "continue", contextPatch: { ai: { summary: "Recovered" } } };
        },
        create_article: async () => ({ kind: "complete", contextPatch: { contentId: "c-retry" } })
      }
    });

    assert.equal(failed?.status, "failed");
    assert.equal(failed?.currentNodeId, "n-ai");
    assert.equal(inputCalls, 1);

    // Mutate external definition graph (must NOT affect run-retry's graphSnapshot)
    originalGraph.edges = [];

    const queued = await retryFailedWorkflowRun("run-retry", store.runRepo);
    assert.equal(queued.status, "pending");
    assert.equal(queued.currentNodeId, "n-ai");

    const recovered = await executeWorkflowRun("run-retry", {
      runRepo: store.runRepo,
      stepRepo: store.stepRepo,
      logger,
      handlers: {
        input: async () => {
          inputCalls += 1;
          return { kind: "continue" };
        },
        ai: async () => {
          aiAttempts += 1;
          return { kind: "continue", contextPatch: { ai: { summary: "Recovered" } } };
        },
        create_article: async () => ({ kind: "complete", contextPatch: { contentId: "c-retry" } })
      }
    });

    assert.equal(recovered?.status, "completed");
    assert.equal(inputCalls, 1, "input node must not re-run on retry");
    assert.equal(aiAttempts, 2);
  });

  it("AC-08: no-ops cleanly when module is disabled and never leaks secrets to logs", async () => {
    const secretVal = "sk-do-not-leak-999";
    const { logs, logger } = createMockLogger();
    const disabledCtx = {
      isEnabled: () => false,
      secrets: new Map([
        ["NEWSDIFY_SECRET_OPENAI_API_KEY", secretVal],
        ["NEWSDIFY_SECRET_IMAP_PASS", "imap-secret-999"]
      ]),
      logger,
      onClose: () => {}
    } as unknown as CoreModuleContext;

    const imapResult = await runImapPollTick({
      ctx: disabledCtx,
      definitions: {
        listEnabled: async () => {
          throw new Error("Should not query definitions when disabled");
        }
      } as never,
      runs: {
        create: async () => null
      } as never
    });
    assert.equal(imapResult.skipped, true);
    assert.equal(imapResult.ingested, 0);

    const store = createInMemoryRunStore();
    const workerResult = await runWorkflowExecutionTick({
      ctx: disabledCtx,
      runRepo: store.runRepo,
      stepRepo: store.stepRepo
    });
    assert.equal(workerResult.processed, false);

    const serializedLogs = JSON.stringify(logs);
    assert.equal(serializedLogs.includes(secretVal), false);
    assert.equal(serializedLogs.includes("imap-secret-999"), false);
  });
});
