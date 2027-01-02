import type { WorkflowAuditLogDto, WorkflowReferenceDto } from "../../../../dto/workflow.dto.ts";
import type { CreateWorkflowReferenceInput } from "../../../../repo/workflow-reference.repo.ts";
import { recordWorkflowAuditEvent, type WorkflowAuditStore } from "../../audit.ts";
import { validateReferenceUrl } from "../../collaboration-routes.ts";
import type { CreateArticleWorkflowNode, WorkflowRunContext } from "../types.ts";

export const DEFAULT_ARTICLE_CONTENT_TYPE = "article";
export const DEFAULT_DRAFT_TITLE = "Untitled Draft";

export class CreateArticleNodeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "CreateArticleNodeError";
    this.code = code;
  }
}

export interface CreateDraftContentInput {
  type: string;
  title: string;
  bodyText: string;
  status: "draft";
  authorId: string | null;
}

export interface CreatedDraftContent {
  id: string;
  type?: string;
  title?: string;
  status?: string;
}

export interface CreateArticleContentServiceLike {
  create(input: CreateDraftContentInput): Promise<CreatedDraftContent>;
}

export interface CreateArticleReferenceRepoLike {
  create(input: CreateWorkflowReferenceInput): Promise<WorkflowReferenceDto>;
}

export interface WorkflowRunLike {
  id: string;
  assignedTo?: string | null;
  contentId?: string | null;
  context: WorkflowRunContext;
}

export interface ExecuteCreateArticleNodeDeps {
  contentService: CreateArticleContentServiceLike;
  referenceRepo: CreateArticleReferenceRepoLike;
  auditStore: Pick<WorkflowAuditStore, "append">;
}

export interface ExecuteCreateArticleNodeResult {
  content: CreatedDraftContent;
  references: WorkflowReferenceDto[];
  mediaReferences: WorkflowReferenceDto[];
  skippedUrls: Array<{ url: string; reason: string }>;
  auditLog: WorkflowAuditLogDto;
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function resolveContentType(node: CreateArticleWorkflowNode, context: WorkflowRunContext): string {
  const email = context.email as (Record<string, unknown> | undefined);
  const config = node.config as Record<string, unknown>;
  return (
    nonEmptyString(context.triage?.contentType) ??
    nonEmptyString(email?.routedContentType) ??
    nonEmptyString(config.defaultContentType) ??
    nonEmptyString(node.config.contentType) ??
    DEFAULT_ARTICLE_CONTENT_TYPE
  );
}

function resolveTitle(context: WorkflowRunContext): string {
  return (
    nonEmptyString(context.triage?.title) ??
    nonEmptyString(context.ai?.suggestedTitle) ??
    nonEmptyString(context.email?.subject) ??
    DEFAULT_DRAFT_TITLE
  );
}

function resolveBodyText(context: WorkflowRunContext): string {
  const draftBody = nonEmptyString(context.ai?.draftBody);
  if (draftBody) {
    return draftBody;
  }

  const sections: string[] = [];
  const summary = nonEmptyString(context.ai?.summary);
  if (summary) {
    sections.push(`## Research Summary\n\n${summary}`);
  }

  const emailBody = nonEmptyString(context.email?.bodyText);
  if (emailBody) {
    sections.push(`## Email Notes\n\n${emailBody}`);
  }

  const triageNotes = nonEmptyString(context.triage?.notes);
  if (triageNotes) {
    sections.push(`## Triage Notes\n\n${triageNotes}`);
  }

  return sections.join("\n\n");
}

function resolveAuthorId(node: CreateArticleWorkflowNode, run: WorkflowRunLike): string | null {
  return (
    nonEmptyString(run.assignedTo) ??
    nonEmptyString(run.context.triage?.assignedTo) ??
    nonEmptyString(run.context.triage?.actorId) ??
    nonEmptyString(node.config.defaultAuthorId) ??
    null
  );
}

interface AttachmentCandidate {
  mediaId: string;
  title: string;
  note?: string;
}

function collectAttachments(context: WorkflowRunContext): AttachmentCandidate[] {
  const seen = new Set<string>();
  const result: AttachmentCandidate[] = [];

  const rawAttachments = context.attachments;
  if (Array.isArray(rawAttachments)) {
    for (const item of rawAttachments) {
      if (typeof item === "string") {
        const mediaId = nonEmptyString(item);
        if (!mediaId || seen.has(mediaId)) continue;
        seen.add(mediaId);
        result.push({ mediaId, title: `Attachment ${mediaId}` });
      } else if (item && typeof item === "object") {
        const record = item as Record<string, unknown>;
        const mediaId = nonEmptyString(record.mediaId) ?? nonEmptyString(record.id);
        if (!mediaId || seen.has(mediaId)) continue;
        seen.add(mediaId);
        const title =
          nonEmptyString(record.title) ??
          nonEmptyString(record.filename) ??
          nonEmptyString(record.name) ??
          `Attachment ${mediaId}`;
        const note = nonEmptyString(record.note);
        result.push({ mediaId, title, ...(note ? { note } : {}) });
      }
    }
  }

  if (Array.isArray(context.mediaIds)) {
    for (const rawId of context.mediaIds) {
      const mediaId = nonEmptyString(rawId);
      if (!mediaId || seen.has(mediaId)) continue;
      seen.add(mediaId);
      result.push({ mediaId, title: `Attachment ${mediaId}` });
    }
  }

  return result;
}

function collectCandidateUrls(context: WorkflowRunContext): string[] {
  const email = context.email as (Record<string, unknown> | undefined);
  const candidates: unknown[] = [];

  if (Array.isArray(email?.extractedUrls)) {
    candidates.push(...email.extractedUrls);
  }
  if (Array.isArray(context.email?.urls)) {
    candidates.push(...context.email.urls);
  }
  if (Array.isArray(context.ai?.references)) {
    candidates.push(...context.ai.references);
  }

  return candidates.filter((entry): entry is string => typeof entry === "string");
}

function deriveUrlTitle(validatedUrl: string): string {
  try {
    const parsed = new URL(validatedUrl);
    return parsed.hostname;
  } catch {
    return validatedUrl;
  }
}

export async function executeCreateArticleNode(
  node: CreateArticleWorkflowNode,
  run: WorkflowRunLike,
  deps: ExecuteCreateArticleNodeDeps
): Promise<ExecuteCreateArticleNodeResult> {
  const requestedStatus = (node.config as Record<string, unknown>).status;
  if (requestedStatus !== undefined && requestedStatus !== "draft") {
    throw new CreateArticleNodeError(
      "INVALID_DRAFT_STATUS",
      `create_article node must always create content with status "draft" (received "${String(requestedStatus)}")`
    );
  }

  const type = resolveContentType(node, run.context);
  const title = resolveTitle(run.context);
  const bodyText = resolveBodyText(run.context);
  const authorId = resolveAuthorId(node, run);

  // Hard security invariant: ALWAYS create content as "draft".
  const content = await deps.contentService.create({
    type,
    title,
    bodyText,
    status: "draft",
    authorId
  });

  const mediaReferences: WorkflowReferenceDto[] = [];
  for (const attachment of collectAttachments(run.context)) {
    const createdRef = await deps.referenceRepo.create({
      contentId: content.id,
      kind: "media",
      mediaId: attachment.mediaId,
      url: null,
      title: attachment.title,
      note: attachment.note ?? "",
      createdBy: authorId
    });
    mediaReferences.push(createdRef);
  }

  const urlReferences: WorkflowReferenceDto[] = [];
  const skippedUrls: Array<{ url: string; reason: string }> = [];
  const seenUrls = new Set<string>();

  for (const rawUrl of collectCandidateUrls(run.context)) {
    let validatedUrl: string;
    try {
      validatedUrl = validateReferenceUrl(rawUrl);
    } catch (err) {
      skippedUrls.push({
        url: rawUrl,
        reason: err instanceof Error ? err.message : String(err)
      });
      continue;
    }

    if (seenUrls.has(validatedUrl)) continue;
    seenUrls.add(validatedUrl);

    const createdRef = await deps.referenceRepo.create({
      contentId: content.id,
      kind: "url",
      url: validatedUrl,
      mediaId: null,
      title: deriveUrlTitle(validatedUrl),
      note: "",
      createdBy: authorId
    });
    urlReferences.push(createdRef);
  }

  run.contentId = content.id;
  run.context.contentId = content.id;

  const auditLog = await recordWorkflowAuditEvent(deps.auditStore, {
    contentId: content.id,
    actorType: "system",
    actorId: null,
    action: "workflow_draft_created",
    fromStatus: null,
    toStatus: "draft",
    metadata: {
      runId: run.id,
      nodeId: node.id,
      contentType: type,
      mediaCount: mediaReferences.length,
      referenceCount: urlReferences.length
    }
  });

  return {
    content,
    references: urlReferences,
    mediaReferences,
    skippedUrls,
    auditLog
  };
}
