import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Attachment, ParsedMail } from "mailparser";
import type { CoreModuleContext } from "../src/interfaces/index.js";
import type { WorkflowDefinitionDto, WorkflowRunDto } from "../src/dto/workflow-engine.dto.js";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_TOTAL_ATTACHMENTS_BYTES,
  createImapAttachmentHook,
  ingestImapAttachments
} from "../src/modules/workflow/engine/imap-attachments.js";
import { runImapPollTick, type ImapMailboxClient } from "../src/modules/workflow/engine/imap-poller.js";

// Minimal valid magic-byte buffers matching validateMediaFile()
const JPEG_BUF = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG_BUF = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const WEBP_BUF = Buffer.from("RIFF\x00\x00\x00\x00WEBP");
const GIF_BUF = Buffer.from("GIF89a\x01\x00\x01\x00");
const PDF_BUF = Buffer.from("%PDF-1.4\n%test\n");

function makeAttachment(filename: string, contentType: string, content: Buffer): Attachment {
  return {
    type: "attachment",
    filename,
    contentType,
    content,
    contentDisposition: "attachment",
    checksum: "",
    size: content.length,
    headers: new Map(),
    headerLines: [],
    related: false
  } as unknown as Attachment;
}

function makeParsedMail(attachments: Attachment[]): ParsedMail {
  return {
    attachments,
    headers: new Map(),
    headerLines: [],
    html: false
  } as unknown as ParsedMail;
}

function createMockContext(): {
  ctx: CoreModuleContext;
  logs: Array<{ level: string; event: string; meta?: Record<string, unknown> }>;
} {
  const logs: Array<{ level: string; event: string; meta?: Record<string, unknown> }> = [];
  const ctx = {
    isEnabled: () => true,
    secrets: new Map([
      ["NEWSDIFY_SECRET_IMAP_HOST", "imap.example.com"],
      ["NEWSDIFY_SECRET_IMAP_PORT", "993"],
      ["NEWSDIFY_SECRET_IMAP_USER", "bot@example.com"],
      ["NEWSDIFY_SECRET_IMAP_PASS", "pass"]
    ]),
    logger: {
      info: (event: string, meta?: Record<string, unknown>) => logs.push({ level: "info", event, meta }),
      warn: (event: string, meta?: Record<string, unknown>) => logs.push({ level: "warn", event, meta }),
      error: (event: string, meta?: Record<string, unknown>) => logs.push({ level: "error", event, meta }),
      debug: (event: string, meta?: Record<string, unknown>) => logs.push({ level: "debug", event, meta })
    },
    onClose: () => {}
  } as unknown as CoreModuleContext;

  return { ctx, logs };
}

describe("workflow IMAP attachments", () => {
  it("ingests valid JPEG, PNG, WebP, GIF, and PDF attachments into Media Library", async () => {
    const { ctx, logs } = createMockContext();
    const uploaded: Array<{ alt: string; declaredMimeType: string; size: number }> = [];
    let nextId = 1;

    const result = await ingestImapAttachments({
      ctx,
      runId: "run-1",
      definitionId: "def-1",
      parsed: makeParsedMail([
        makeAttachment("photo.jpg", "image/jpeg", JPEG_BUF),
        makeAttachment("diagram.png", "image/png", PNG_BUF),
        makeAttachment("hero.webp", "image/webp", WEBP_BUF),
        makeAttachment("anim.gif", "image/gif", GIF_BUF),
        makeAttachment("brief.pdf", "application/pdf", PDF_BUF)
      ]),
      uploadMedia: async (input) => {
        uploaded.push({
          alt: input.alt,
          declaredMimeType: input.declaredMimeType,
          size: input.buffer.length
        });
        return { id: `media-${nextId++}` };
      }
    });

    assert.equal(result.attachments.length, 5);
    assert.equal(result.skippedAttachments.length, 0);
    assert.deepEqual(result.mediaIds, ["media-1", "media-2", "media-3", "media-4", "media-5"]);
    assert.equal(uploaded.length, 5);
    assert.equal(logs.length, 0);
  });

  it("skips unsupported MIME types and spoofed magic bytes without failing valid attachments", async () => {
    const { ctx, logs } = createMockContext();
    const result = await ingestImapAttachments({
      ctx,
      runId: "run-2",
      definitionId: "def-1",
      parsed: makeParsedMail([
        makeAttachment("evil.svg", "image/svg+xml", Buffer.from("<svg></svg>")),
        makeAttachment("doc.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", Buffer.from("PK\x03\x04")),
        makeAttachment("fake.png", "image/png", Buffer.from("not-really-a-png")),
        makeAttachment("good.pdf", "application/pdf", PDF_BUF)
      ]),
      uploadMedia: async () => ({ id: "media-ok" })
    });

    assert.equal(result.attachments.length, 1);
    assert.equal(result.attachments[0].mediaId, "media-ok");
    assert.equal(result.skippedAttachments.length, 3);
    assert.equal(result.skippedAttachments[0].filename, "evil.svg");
    assert.equal(result.skippedAttachments[1].filename, "doc.docx");
    assert.equal(result.skippedAttachments[2].filename, "fake.png");
    assert.equal(logs.filter((l) => l.event === "workflow.imap.attachment_skipped").length, 3);
  });

  it("enforces 10 MB per-attachment and 25 MB total email caps", async () => {
    const { ctx } = createMockContext();
    const elevenMb = Buffer.concat([PNG_BUF, Buffer.alloc(MAX_ATTACHMENT_BYTES + 1 - PNG_BUF.length)]);
    const nineMb = Buffer.concat([PNG_BUF, Buffer.alloc(9 * 1024 * 1024 - PNG_BUF.length)]);
    const eightMb = Buffer.concat([PNG_BUF, Buffer.alloc(8 * 1024 * 1024 - PNG_BUF.length)]);

    assert.equal(MAX_ATTACHMENT_BYTES, 10 * 1024 * 1024);
    assert.equal(MAX_TOTAL_ATTACHMENTS_BYTES, 25 * 1024 * 1024);

    let count = 0;
    const result = await ingestImapAttachments({
      ctx,
      runId: "run-3",
      definitionId: "def-1",
      parsed: makeParsedMail([
        makeAttachment("too-big.png", "image/png", elevenMb),
        makeAttachment("ok-1.png", "image/png", nineMb),
        makeAttachment("ok-2.png", "image/png", nineMb),
        makeAttachment("over-total.png", "image/png", eightMb)
      ]),
      uploadMedia: async () => ({ id: `m-${++count}` })
    });

    assert.equal(result.attachments.length, 2);
    assert.deepEqual(
      result.attachments.map((a) => a.filename),
      ["ok-1.png", "ok-2.png"]
    );
    assert.equal(result.skippedAttachments.length, 2);
    assert.equal(result.skippedAttachments[0].filename, "too-big.png");
    assert.equal(result.skippedAttachments[1].filename, "over-total.png");
  });

  it("wires into imap-poller onAttachments hook and persists context.attachments[] and skippedAttachments[]", async () => {
    const { ctx } = createMockContext();
    const boundary = "b12345";
    const rawEmail = Buffer.from(
      [
        "Message-ID: <attach-001@news.org>",
        "From: editor@news.org",
        "To: tips@example.com",
        "Subject: With attachments",
        `Content-Type: multipart/mixed; boundary="${boundary}"`,
        "",
        `--${boundary}`,
        "Content-Type: text/plain; charset=utf-8",
        "",
        "See attached photo and script.",
        `--${boundary}`,
        'Content-Type: image/png; name="cover.png"',
        "Content-Transfer-Encoding: base64",
        'Content-Disposition: attachment; filename="cover.png"',
        "",
        PNG_BUF.toString("base64"),
        `--${boundary}`,
        'Content-Type: text/html; name="page.html"',
        "Content-Transfer-Encoding: base64",
        'Content-Disposition: attachment; filename="page.html"',
        "",
        Buffer.from("<html></html>").toString("base64"),
        `--${boundary}--`,
        ""
      ].join("\r\n"),
      "utf8"
    );

    const store = new Map<string, WorkflowRunDto>();
    const runs = {
      findByDedupeKey: async (key: string) =>
        [...store.values()].find((r) => r.dedupeKey === key) ?? null,
      create: async (input: Record<string, unknown>) => {
        const run = {
          id: "run-attach-1",
          ...input,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          completedAt: null
        } as unknown as WorkflowRunDto;
        store.set(run.id, run);
        return run;
      },
      getById: async (id: string) => store.get(id) ?? null,
      updateState: async (id: string, input: { context?: Record<string, unknown> }) => {
        const existing = store.get(id);
        if (!existing) return null;
        const updated = { ...existing, context: input.context ?? existing.context };
        store.set(id, updated);
        return updated;
      }
    };

    const definition: WorkflowDefinitionDto = {
      id: "def-1",
      slug: "intake",
      name: "Intake",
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
              recipientAddresses: ["tips@example.com"],
              senderAllowlist: ["editor@news.org"]
            }
          }
        ],
        edges: []
      },
      createdBy: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const fakeClient: ImapMailboxClient = {
      connect: async () => {},
      logout: async () => {},
      getMailboxLock: async () => ({ release: () => {} }),
      search: async () => [1],
      fetchOne: async () => ({ uid: 1, source: rawEmail }),
      messageFlagsAdd: async () => {},
      messageMove: async () => {}
    };

    const onAttachments = createImapAttachmentHook({
      uploadMedia: async () => ({ id: "media-cover-1" }),
      runs
    });

    const tick = await runImapPollTick({
      ctx,
      definitions: { listEnabled: async () => [definition] },
      runs,
      createClient: () => fakeClient,
      advisoryLock: { tryLock: async () => true, unlock: async () => {} },
      onAttachments
    });

    assert.equal(tick.ingested, 1);
    const saved = store.get("run-attach-1");
    assert.ok(saved);
    const attachments = saved.context.attachments as Array<{ mediaId: string; filename: string }>;
    const skipped = saved.context.skippedAttachments as Array<{ filename: string }>;
    assert.equal(attachments.length, 1);
    assert.equal(attachments[0].mediaId, "media-cover-1");
    assert.equal(attachments[0].filename, "cover.png");
    assert.equal(skipped.length, 1);
    assert.equal(skipped[0].filename, "page.html");
  });
});
