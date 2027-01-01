import { sql } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject, type ParsedMail } from "mailparser";
import type { CoreModuleContext } from "../../../interfaces/index.js";
import type { WorkflowDefinitionDto } from "../../../dto/workflow-engine.dto.js";
import type { WorkflowDefinitionRepository } from "../../../repo/workflow-definition.repo.js";
import type { WorkflowRunRepository } from "../../../repo/workflow-run.repo.js";
import type {
  InputNodeConfig,
  InputWorkflowNode,
  WorkflowEmailContext,
  WorkflowGraph
} from "./types.js";

export const WORKFLOW_IMAP_POLL_INTERVAL_MS = 60_000;
export const WORKFLOW_IMAP_ADVISORY_LOCK_ID = 8_240_120_014;
const DEFAULT_IMAP_FOLDER = "INBOX";
const DEFAULT_CONTENT_TYPE = "article";
const URL_REGEX = /https?:\/\/[^\s<>()"']+/gi;

export interface ResolvedWorkflowImapConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  secure: boolean;
}

export interface ImapFetchedMessage {
  uid: number;
  source: Buffer | string;
  flags?: Set<string>;
}

export interface ImapMailboxLock {
  release(): void;
}

export interface ImapMailboxClient {
  connect(): Promise<void>;
  logout(): Promise<void>;
  close?(): void;
  getMailboxLock(mailbox: string): Promise<ImapMailboxLock>;
  search(query: { seen?: boolean }): Promise<number[]>;
  fetchOne(
    uid: number,
    options: { source: boolean; flags?: boolean },
    queryOptions?: { uid?: boolean }
  ): Promise<ImapFetchedMessage | false>;
  messageFlagsAdd(
    uid: number,
    flags: string[],
    queryOptions?: { uid?: boolean }
  ): Promise<unknown>;
  messageMove(
    uid: number,
    destination: string,
    queryOptions?: { uid?: boolean }
  ): Promise<unknown>;
}

export type ImapClientFactory = (config: ResolvedWorkflowImapConfig) => ImapMailboxClient;

export interface ImapAdvisoryLock {
  tryLock(): Promise<boolean>;
  unlock(): Promise<void>;
}

export interface ImapAttachmentHookInput {
  ctx: CoreModuleContext;
  parsed: ParsedMail;
  runId: string;
  definitionId: string;
  email: WorkflowEmailContext;
}

export type ImapAttachmentHook = (input: ImapAttachmentHookInput) => Promise<string[]>;

export interface RunImapPollTickOptions {
  ctx: CoreModuleContext;
  definitions: Pick<WorkflowDefinitionRepository, "listEnabled"> | null;
  runs: Pick<WorkflowRunRepository, "create" | "findByDedupeKey"> | null;
  folder?: string;
  processedFolder?: string;
  createClient?: ImapClientFactory;
  advisoryLock?: ImapAdvisoryLock;
  onAttachments?: ImapAttachmentHook;
  onActiveClientChange?: (client: ImapMailboxClient | null) => void;
}

export interface ImapPollTickResult {
  skipped: boolean;
  reason?: "disabled" | "unconfigured" | "no_db" | "locked" | "no_definitions";
  scanned: number;
  ingested: number;
  duplicates: number;
  untrusted: number;
  unmatched: number;
  errors: number;
}

export interface StartWorkflowImapPollerOptions {
  ctx: CoreModuleContext;
  definitions: Pick<WorkflowDefinitionRepository, "listEnabled"> | null;
  runs: Pick<WorkflowRunRepository, "create" | "findByDedupeKey"> | null;
  intervalMs?: number;
  folder?: string;
  processedFolder?: string;
  createClient?: ImapClientFactory;
  advisoryLock?: ImapAdvisoryLock;
  onAttachments?: ImapAttachmentHook;
}

function parseTlsFlag(value: string | undefined): boolean {
  if (!value) {
    return true;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }
  return true;
}

export function resolveWorkflowImapConfig(
  ctx: CoreModuleContext
): ResolvedWorkflowImapConfig | null {
  const host = ctx.secrets.get("NEWSDIFY_SECRET_IMAP_HOST")?.trim() || "";
  const user = ctx.secrets.get("NEWSDIFY_SECRET_IMAP_USER")?.trim() || "";
  const pass = ctx.secrets.get("NEWSDIFY_SECRET_IMAP_PASS") || "";

  if (!host || !user || !pass) {
    return null;
  }

  const secure = parseTlsFlag(ctx.secrets.get("NEWSDIFY_SECRET_IMAP_TLS"));
  const portRaw = ctx.secrets.get("NEWSDIFY_SECRET_IMAP_PORT")?.trim();
  const parsedPort = portRaw ? Number.parseInt(portRaw, 10) : NaN;
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : secure ? 993 : 143;

  return { host, port, user, pass, secure };
}

export function createImapFlowClient(config: ResolvedWorkflowImapConfig): ImapMailboxClient {
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass
    },
    logger: false
  });

  return {
    connect: () => client.connect(),
    logout: () => client.logout(),
    close: () => client.close(),
    getMailboxLock: (mailbox: string) => client.getMailboxLock(mailbox),
    search: async (query: { seen?: boolean }) => {
      const result = await client.search(query, { uid: true });
      return Array.isArray(result) ? result : [];
    },
    fetchOne: async (uid, options, queryOptions) => {
      const result = await client.fetchOne(String(uid), options, queryOptions);
      if (!result || !result.source) {
        return false;
      }
      return {
        uid: result.uid,
        source: result.source,
        flags: result.flags
      };
    },
    messageFlagsAdd: (uid, flags, queryOptions) =>
      client.messageFlagsAdd(String(uid), flags, queryOptions),
    messageMove: (uid, destination, queryOptions) =>
      client.messageMove(String(uid), destination, queryOptions)
  };
}

function createPgAdvisoryLock(ctx: CoreModuleContext): ImapAdvisoryLock {
  return {
    async tryLock(): Promise<boolean> {
      if (!ctx.db) {
        return false;
      }
      const result = await ctx.db.execute(
        sql`SELECT pg_try_advisory_lock(${WORKFLOW_IMAP_ADVISORY_LOCK_ID}) AS locked`
      );
      const row = (result as { rows?: Array<{ locked?: boolean }> }).rows?.[0];
      return Boolean(row?.locked);
    },
    async unlock(): Promise<void> {
      if (!ctx.db) {
        return;
      }
      await ctx.db.execute(sql`SELECT pg_advisory_unlock(${WORKFLOW_IMAP_ADVISORY_LOCK_ID})`);
    }
  };
}

function sanitizeErrorMessage(error: unknown, secrets: CoreModuleContext["secrets"]): string {
  let message = error instanceof Error ? error.message : String(error);
  const pass = secrets.get("NEWSDIFY_SECRET_IMAP_PASS");
  if (pass) {
    message = message.replaceAll(pass, "[REDACTED]");
  }
  const user = secrets.get("NEWSDIFY_SECRET_IMAP_USER");
  if (user) {
    message = message.replaceAll(user, "[REDACTED]");
  }
  return message.slice(0, 500);
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function extractAddressesFromObject(
  field: AddressObject | AddressObject[] | undefined
): string[] {
  if (!field) {
    return [];
  }
  const list = Array.isArray(field) ? field : [field];
  const out: string[] = [];
  for (const item of list) {
    for (const entry of item.value ?? []) {
      if (entry.address) {
        out.push(normalizeEmail(entry.address));
      }
    }
  }
  return out;
}

function extractDeliveredToAddresses(parsed: ParsedMail): string[] {
  const headerValue = parsed.headers?.get("delivered-to");
  if (!headerValue) {
    return [];
  }
  const rawList = Array.isArray(headerValue) ? headerValue : [headerValue];
  const addresses: string[] = [];
  for (const raw of rawList) {
    if (typeof raw === "object" && raw !== null && "value" in raw) {
      addresses.push(...extractAddressesFromObject(raw as AddressObject));
      continue;
    }
    const str = typeof raw === "string" ? raw : String(raw);
    const angleMatch = str.match(/<([^>]+)>/g);
    if (angleMatch) {
      for (const m of angleMatch) {
        addresses.push(normalizeEmail(m.slice(1, -1)));
      }
    } else if (str.includes("@")) {
      for (const part of str.split(",")) {
        const cleaned = normalizeEmail(part);
        if (cleaned.includes("@")) {
          addresses.push(cleaned);
        }
      }
    }
  }
  return addresses;
}

function extractUrls(text: string): string[] {
  const matches = text.match(URL_REGEX) ?? [];
  const unique = new Set<string>();
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?)]+$/, "");
    if (cleaned) {
      unique.add(cleaned);
    }
  }
  return [...unique];
}

function normalizeMessageId(messageId: string | undefined, folder: string, uid: number): string {
  const trimmed = (messageId ?? "").trim().replace(/^<|>$/g, "");
  return trimmed || `uid:${folder}:${uid}`;
}

function getInputNode(definition: WorkflowDefinitionDto): InputWorkflowNode | null {
  const graph = definition.graph as Partial<WorkflowGraph> | undefined;
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const entryNode = graph?.entryNodeId
    ? nodes.find((n) => n.id === graph.entryNodeId && n.type === "input")
    : undefined;
  const inputNode = entryNode ?? nodes.find((n) => n.type === "input");
  return inputNode ? (inputNode as InputWorkflowNode) : null;
}

function matchDefinitionByRecipient(
  definitions: WorkflowDefinitionDto[],
  recipients: string[]
): { definition: WorkflowDefinitionDto; inputNode: InputWorkflowNode } | null {
  if (recipients.length === 0) {
    return null;
  }
  const recipientSet = new Set(recipients.map(normalizeEmail));
  for (const definition of definitions) {
    const inputNode = getInputNode(definition);
    if (!inputNode) {
      continue;
    }
    const configured = (inputNode.config.recipientAddresses ?? []).map(normalizeEmail);
    if (configured.some((addr) => recipientSet.has(addr))) {
      return { definition, inputNode };
    }
  }
  return null;
}

function isSenderTrusted(
  fromAddress: string,
  folder: string,
  config: InputNodeConfig
): boolean {
  const trustedFolder = config.trustedFolder?.trim();
  if (trustedFolder && trustedFolder === folder) {
    return true;
  }

  const normalizedFrom = normalizeEmail(fromAddress);
  if (!normalizedFrom) {
    return false;
  }

  const allowlist = (config.senderAllowlist ?? []).map(normalizeEmail).filter(Boolean);
  for (const entry of allowlist) {
    if (entry.startsWith("@")) {
      if (normalizedFrom.endsWith(entry)) {
        return true;
      }
    } else if (normalizedFrom === entry) {
      return true;
    }
  }

  return false;
}

async function postProcessMessage(
  client: ImapMailboxClient,
  uid: number,
  processedFolder: string | undefined
): Promise<void> {
  if (processedFolder) {
    await client.messageMove(uid, processedFolder, { uid: true });
  } else {
    await client.messageFlagsAdd(uid, ["\\Seen"], { uid: true });
  }
}

export async function runImapPollTick(
  options: RunImapPollTickOptions
): Promise<ImapPollTickResult> {
  const { ctx, definitions, runs } = options;
  const folder = options.folder?.trim() || DEFAULT_IMAP_FOLDER;
  const result: ImapPollTickResult = {
    skipped: false,
    scanned: 0,
    ingested: 0,
    duplicates: 0,
    untrusted: 0,
    unmatched: 0,
    errors: 0
  };

  if (!ctx.isEnabled()) {
    return { ...result, skipped: true, reason: "disabled" };
  }

  const imapConfig = resolveWorkflowImapConfig(ctx);
  if (!imapConfig) {
    return { ...result, skipped: true, reason: "unconfigured" };
  }

  if (!definitions || !runs) {
    return { ...result, skipped: true, reason: "no_db" };
  }

  const lock = options.advisoryLock ?? createPgAdvisoryLock(ctx);
  const locked = await lock.tryLock();
  if (!locked) {
    return { ...result, skipped: true, reason: "locked" };
  }

  let client: ImapMailboxClient | null = null;
  let mailboxLock: ImapMailboxLock | null = null;

  try {
    const enabledDefinitions = await definitions.listEnabled();
    if (enabledDefinitions.length === 0) {
      return { ...result, skipped: true, reason: "no_definitions" };
    }

    const factory = options.createClient ?? createImapFlowClient;
    client = factory(imapConfig);
    options.onActiveClientChange?.(client);
    await client.connect();

    mailboxLock = await client.getMailboxLock(folder);
    const uids = await client.search({ seen: false });
    result.scanned = uids.length;

    for (const uid of uids) {
      try {
        const fetched = await client.fetchOne(uid, { source: true, flags: true }, { uid: true });
        if (!fetched || !fetched.source) {
          continue;
        }

        const parsed = await simpleParser(fetched.source);
        const messageId = normalizeMessageId(parsed.messageId, folder, uid);
        const fromList = extractAddressesFromObject(parsed.from);
        const fromAddress = fromList[0] ?? "";
        const toAddresses = [
          ...new Set([
            ...extractAddressesFromObject(parsed.to),
            ...extractDeliveredToAddresses(parsed)
          ])
        ];
        const subject = parsed.subject?.trim() ?? "";
        const bodyText = parsed.text?.trim() ?? "";
        const urls = extractUrls(bodyText);

        const match = matchDefinitionByRecipient(enabledDefinitions, toAddresses);
        if (!match) {
          result.unmatched += 1;
          continue;
        }

        const { definition, inputNode } = match;
        if (!isSenderTrusted(fromAddress, folder, inputNode.config)) {
          result.untrusted += 1;
          ctx.logger.warn("workflow.imap.untrusted_skipped", {
            definitionId: definition.id,
            messageId,
            folder
          });
          continue;
        }

        const dedupeKey = `imap:${messageId}`;
        const existing = await runs.findByDedupeKey(dedupeKey);
        const targetProcessedFolder =
          options.processedFolder?.trim() || inputNode.config.processedFolder?.trim() || undefined;

        if (existing) {
          result.duplicates += 1;
          await postProcessMessage(client, uid, targetProcessedFolder);
          continue;
        }

        const emailContext: WorkflowEmailContext = {
          messageId,
          from: fromAddress,
          to: toAddresses,
          subject,
          bodyText,
          urls,
          folder
        };

        const contentType = inputNode.config.contentType?.trim() || DEFAULT_CONTENT_TYPE;
        const graph = definition.graph as Partial<WorkflowGraph>;
        const createdRun = await runs.create({
          definitionId: definition.id,
          definitionVersion: definition.version,
          graphSnapshot: definition.graph,
          triggerSource: "email",
          dedupeKey,
          status: "pending",
          currentNodeId: typeof graph.entryNodeId === "string" ? graph.entryNodeId : inputNode.id,
          context: {
            email: emailContext,
            contentType
          }
        });

        if (options.onAttachments && parsed.attachments && parsed.attachments.length > 0) {
          await options.onAttachments({
            ctx,
            parsed,
            runId: createdRun.id,
            definitionId: definition.id,
            email: emailContext
          });
        }

        await postProcessMessage(client, uid, targetProcessedFolder);
        result.ingested += 1;
      } catch (error) {
        result.errors += 1;
        ctx.logger.error("workflow.imap.message_failed", {
          uid,
          folder,
          error: sanitizeErrorMessage(error, ctx.secrets)
        });
      }
    }

    return result;
  } finally {
    try {
      mailboxLock?.release();
    } catch {
      // ignore release errors during cleanup
    }
    try {
      await client?.logout();
    } catch {
      client?.close?.();
    } finally {
      options.onActiveClientChange?.(null);
      await lock.unlock();
    }
  }
}

export function startWorkflowImapPoller(options: StartWorkflowImapPollerOptions): {
  stop(): void;
} {
  const intervalMs = options.intervalMs ?? WORKFLOW_IMAP_POLL_INTERVAL_MS;
  let stopped = false;
  let inFlight = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let activeClient: ImapMailboxClient | null = null;

  const scheduleNext = () => {
    if (stopped) {
      return;
    }
    timer = setTimeout(() => {
      void runTick();
    }, intervalMs);
    timer.unref?.();
  };

  const runTick = async () => {
    if (stopped || inFlight) {
      return;
    }
    inFlight = true;
    try {
      await runImapPollTick({
        ctx: options.ctx,
        definitions: options.definitions,
        runs: options.runs,
        folder: options.folder,
        processedFolder: options.processedFolder,
        createClient: options.createClient,
        advisoryLock: options.advisoryLock,
        onAttachments: options.onAttachments,
        onActiveClientChange: (client) => {
          activeClient = client;
        }
      });
    } catch (error) {
      options.ctx.logger.error("workflow.imap.poll_failed", {
        error: sanitizeErrorMessage(error, options.ctx.secrets)
      });
    } finally {
      inFlight = false;
      scheduleNext();
    }
  };

  const stop = () => {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (activeClient) {
      try {
        activeClient.close?.();
      } catch {
        // ignore close errors during shutdown
      }
      activeClient = null;
    }
  };

  options.ctx.onClose(stop);
  scheduleNext();
  return { stop };
}
