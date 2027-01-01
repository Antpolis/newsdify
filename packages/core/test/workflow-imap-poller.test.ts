import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CoreModuleContext } from "../src/interfaces/index.js";
import type { WorkflowDefinitionDto, WorkflowRunDto } from "../src/dto/workflow-engine.dto.js";
import {
  resolveWorkflowImapConfig,
  runImapPollTick,
  startWorkflowImapPoller,
  type ImapMailboxClient
} from "../src/modules/workflow/engine/imap-poller.js";

function createMockContext(overrides: {
  enabled?: boolean;
  secrets?: Record<string, string>;
} = {}): {
  ctx: CoreModuleContext;
  logs: Array<{ level: string; event: string; meta?: Record<string, unknown> }>;
  closeHandlers: Array<() => void | Promise<void>>;
} {
  const logs: Array<{ level: string; event: string; meta?: Record<string, unknown> }> = [];
  const closeHandlers: Array<() => void | Promise<void>> = [];
  const secretMap = new Map(Object.entries(overrides.secrets ?? {}));
  const enabled = overrides.enabled ?? true;

  const ctx = {
    isEnabled: () => enabled,
    secrets: secretMap,
    logger: {
      info: (event: string, meta?: Record<string, unknown>) => logs.push({ level: "info", event, meta }),
      warn: (event: string, meta?: Record<string, unknown>) => logs.push({ level: "warn", event, meta }),
      error: (event: string, meta?: Record<string, unknown>) => logs.push({ level: "error", event, meta }),
      debug: (event: string, meta?: Record<string, unknown>) => logs.push({ level: "debug", event, meta })
    },
    onClose: (fn: () => void | Promise<void>) => {
      closeHandlers.push(fn);
    }
  } as unknown as CoreModuleContext;

  return { ctx, logs, closeHandlers };
}

function buildDefinition(overrides: {
  id?: string;
  recipientAddresses?: string[];
  senderAllowlist?: string[];
  trustedFolder?: string;
  processedFolder?: string;
  contentType?: string;
} = {}): WorkflowDefinitionDto {
  return {
    id: overrides.id ?? "def-1",
    slug: "news-intake",
    name: "News Intake",
    description: "",
    isTemplate: false,
    enabled: true,
    version: 3,
    graph: {
      entryNodeId: "input-1",
      nodes: [
        {
          id: "input-1",
          type: "input",
          position: { x: 0, y: 0 },
          config: {
            recipientAddresses: overrides.recipientAddresses ?? ["tips@example.com"],
            senderAllowlist: overrides.senderAllowlist ?? ["editor@news.org", "@trusted.org"],
            trustedFolder: overrides.trustedFolder,
            processedFolder: overrides.processedFolder,
            contentType: overrides.contentType
          }
        }
      ],
      edges: []
    },
    createdBy: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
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

function createFakeImapClient(messages: Array<{ uid: number; source: Buffer }>): {
  client: ImapMailboxClient;
  flagged: Array<{ uid: number; flags: string[] }>;
  moved: Array<{ uid: number; destination: string }>;
  state: { connected: boolean; loggedOut: boolean; closed: boolean; lockReleased: boolean };
} {
  const flagged: Array<{ uid: number; flags: string[] }> = [];
  const moved: Array<{ uid: number; destination: string }> = [];
  const state = { connected: false, loggedOut: false, closed: false, lockReleased: false };

  const client: ImapMailboxClient = {
    connect: async () => {
      state.connected = true;
    },
    logout: async () => {
      state.loggedOut = true;
    },
    close: () => {
      state.closed = true;
    },
    getMailboxLock: async () => ({
      release: () => {
        state.lockReleased = true;
      }
    }),
    search: async () => messages.map((m) => m.uid),
    fetchOne: async (uid) => {
      const found = messages.find((m) => m.uid === uid);
      return found ? { uid: found.uid, source: found.source } : false;
    },
    messageFlagsAdd: async (uid, flags) => {
      flagged.push({ uid, flags });
    },
    messageMove: async (uid, destination) => {
      moved.push({ uid, destination });
    }
  };

  return { client, flagged, moved, state };
}

function createFakeRunRepo() {
  const byDedupe = new Map<string, WorkflowRunDto>();
  const created: WorkflowRunDto[] = [];

  return {
    created,
    repo: {
      findByDedupeKey: async (key: string) => byDedupe.get(key) ?? null,
      create: async (input: Record<string, unknown>) => {
        const run = {
          id: `run-${created.length + 1}`,
          ...input,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          completedAt: null
        } as unknown as WorkflowRunDto;
        created.push(run);
        if (typeof input.dedupeKey === "string") {
          byDedupe.set(input.dedupeKey, run);
        }
        return run;
      }
    }
  };
}

const VALID_SECRETS = {
  NEWSDIFY_SECRET_IMAP_HOST: "imap.example.com",
  NEWSDIFY_SECRET_IMAP_PORT: "993",
  NEWSDIFY_SECRET_IMAP_USER: "bot@example.com",
  NEWSDIFY_SECRET_IMAP_PASS: "super-secret-pass"
};

describe("workflow IMAP poller", () => {
  it("returns unconfigured no-op when IMAP secrets are missing", async () => {
    const { ctx } = createMockContext({ secrets: {} });
    assert.equal(resolveWorkflowImapConfig(ctx), null);

    const result = await runImapPollTick({
      ctx,
      definitions: { listEnabled: async () => [buildDefinition()] },
      runs: createFakeRunRepo().repo
    });

    assert.equal(result.skipped, true);
    assert.equal(result.reason, "unconfigured");
  });

  it("routes by To/Delivered-To, extracts URLs, enforces default contentType, and marks \\Seen", async () => {
    const { ctx } = createMockContext({ secrets: VALID_SECRETS });
    const raw = buildRawEmail({
      messageId: "msg-001@news.org",
      from: "Editor <editor@news.org>",
      to: "other@example.com",
      deliveredTo: "tips@example.com",
      subject: "Breaking lead",
      body: "Check https://example.com/story and http://news.test/ref."
    });
    const fake = createFakeImapClient([{ uid: 10, source: raw }]);
    const runs = createFakeRunRepo();

    let unlocked = false;
    const result = await runImapPollTick({
      ctx,
      definitions: { listEnabled: async () => [buildDefinition()] },
      runs: runs.repo,
      createClient: () => fake.client,
      advisoryLock: {
        tryLock: async () => true,
        unlock: async () => {
          unlocked = true;
        }
      }
    });

    assert.equal(result.skipped, false);
    assert.equal(result.scanned, 1);
    assert.equal(result.ingested, 1);
    assert.equal(runs.created.length, 1);
    assert.equal(runs.created[0].dedupeKey, "imap:msg-001@news.org");
    assert.equal(runs.created[0].triggerSource, "email");
    assert.equal(runs.created[0].context.contentType, "article");
    assert.deepEqual(
      (runs.created[0].context.email as { urls?: string[] }).urls,
      ["https://example.com/story", "http://news.test/ref"]
    );
    assert.deepEqual(fake.flagged, [{ uid: 10, flags: ["\\Seen"] }]);
    assert.equal(fake.moved.length, 0);
    assert.equal(fake.state.lockReleased, true);
    assert.equal(fake.state.loggedOut, true);
    assert.equal(unlocked, true);
  });

  it("skips untrusted senders and logs workflow.imap.untrusted_skipped", async () => {
    const { ctx, logs } = createMockContext({ secrets: VALID_SECRETS });
    const raw = buildRawEmail({
      messageId: "msg-002@spam.org",
      from: "attacker@spam.org",
      to: "tips@example.com",
      subject: "Spam",
      body: "Buy now"
    });
    const fake = createFakeImapClient([{ uid: 11, source: raw }]);
    const runs = createFakeRunRepo();

    const result = await runImapPollTick({
      ctx,
      definitions: { listEnabled: async () => [buildDefinition()] },
      runs: runs.repo,
      createClient: () => fake.client,
      advisoryLock: { tryLock: async () => true, unlock: async () => {} }
    });

    assert.equal(result.untrusted, 1);
    assert.equal(result.ingested, 0);
    assert.equal(runs.created.length, 0);
    assert.ok(logs.some((l) => l.event === "workflow.imap.untrusted_skipped"));
  });

  it("trusts sender when email arrives in configured trustedFolder", async () => {
    const { ctx } = createMockContext({ secrets: VALID_SECRETS });
    const raw = buildRawEmail({
      messageId: "msg-003@external.org",
      from: "guest@external.org",
      to: "tips@example.com",
      subject: "Trusted folder mail",
      body: "Valid tip"
    });
    const fake = createFakeImapClient([{ uid: 12, source: raw }]);
    const runs = createFakeRunRepo();

    const result = await runImapPollTick({
      ctx,
      folder: "Editorial-Trusted",
      definitions: {
        listEnabled: async () => [
          buildDefinition({
            senderAllowlist: [],
            trustedFolder: "Editorial-Trusted",
            processedFolder: "Processed",
            contentType: "news"
          })
        ]
      },
      runs: runs.repo,
      createClient: () => fake.client,
      advisoryLock: { tryLock: async () => true, unlock: async () => {} }
    });

    assert.equal(result.ingested, 1);
    assert.equal(runs.created[0].context.contentType, "news");
    assert.deepEqual(fake.moved, [{ uid: 12, destination: "Processed" }]);
    assert.equal(fake.flagged.length, 0);
  });

  it("deduplicates by imap:<message_id> across repeat polls", async () => {
    const { ctx } = createMockContext({ secrets: VALID_SECRETS });
    const raw = buildRawEmail({
      messageId: "msg-004@news.org",
      from: "reporter@trusted.org",
      to: "tips@example.com",
      subject: "Repeat mail",
      body: "Hello"
    });
    const runs = createFakeRunRepo();
    const defs = { listEnabled: async () => [buildDefinition()] };
    const lock = { tryLock: async () => true, unlock: async () => {} };

    const first = await runImapPollTick({
      ctx,
      definitions: defs,
      runs: runs.repo,
      createClient: () => createFakeImapClient([{ uid: 13, source: raw }]).client,
      advisoryLock: lock
    });
    const secondFake = createFakeImapClient([{ uid: 13, source: raw }]);
    const second = await runImapPollTick({
      ctx,
      definitions: defs,
      runs: runs.repo,
      createClient: () => secondFake.client,
      advisoryLock: lock
    });

    assert.equal(first.ingested, 1);
    assert.equal(second.ingested, 0);
    assert.equal(second.duplicates, 1);
    assert.equal(runs.created.length, 1);
    assert.deepEqual(secondFake.flagged, [{ uid: 13, flags: ["\\Seen"] }]);
  });

  it("registers stop handler on ctx.onClose()", () => {
    const { ctx, closeHandlers } = createMockContext({ secrets: VALID_SECRETS });
    const poller = startWorkflowImapPoller({
      ctx,
      definitions: null,
      runs: null,
      intervalMs: 60_000
    });
    assert.equal(closeHandlers.length, 1);
    poller.stop();
  });
});
