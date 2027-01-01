import type { ParsedMail } from "mailparser";
import type { CoreModuleContext } from "../../../interfaces/index.js";
import type { WorkflowRunRepository } from "../../../repo/workflow-run.repo.js";
import { validateMediaFile } from "../../../ulti/media.ulti.js";
import type { ImapAttachmentHook } from "./imap-poller.js";

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_ATTACHMENTS_BYTES = 25 * 1024 * 1024;

export interface WorkflowIngestedAttachment {
  mediaId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

export interface WorkflowSkippedAttachment {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  reason: string;
}

export interface IngestImapAttachmentsResult {
  attachments: WorkflowIngestedAttachment[];
  skippedAttachments: WorkflowSkippedAttachment[];
  mediaIds: string[];
}

export type ImapAttachmentUploader = (input: {
  buffer: Buffer;
  declaredMimeType: string;
  alt: string;
  actorId: string;
}) => Promise<{ id: string }>;

export interface IngestImapAttachmentsOptions {
  ctx: CoreModuleContext;
  parsed: ParsedMail;
  runId: string;
  definitionId: string;
  uploadMedia: ImapAttachmentUploader;
  maxAttachmentBytes?: number;
  maxTotalBytes?: number;
}

export interface CreateImapAttachmentHookOptions {
  uploadMedia: ImapAttachmentUploader;
  runs?: Pick<WorkflowRunRepository, "getById" | "updateState"> | null;
  maxAttachmentBytes?: number;
  maxTotalBytes?: number;
}

export async function ingestImapAttachments(
  options: IngestImapAttachmentsOptions
): Promise<IngestImapAttachmentsResult> {
  const { ctx, parsed, runId, definitionId, uploadMedia } = options;
  const maxAttachmentBytes = options.maxAttachmentBytes ?? MAX_ATTACHMENT_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? MAX_TOTAL_ATTACHMENTS_BYTES;

  const attachments: WorkflowIngestedAttachment[] = [];
  const skippedAttachments: WorkflowSkippedAttachment[] = [];
  const mediaIds: string[] = [];
  let totalAcceptedBytes = 0;

  const list = parsed.attachments ?? [];

  for (const attachment of list) {
    const filename = attachment.filename?.trim() || "attachment";
    const declaredMimeType = attachment.contentType?.trim() || "application/octet-stream";
    const buffer = Buffer.isBuffer(attachment.content)
      ? attachment.content
      : Buffer.from(attachment.content);
    const sizeBytes = buffer.length;

    const recordSkip = (reason: string) => {
      skippedAttachments.push({
        filename,
        mimeType: declaredMimeType,
        sizeBytes,
        reason
      });
      ctx.logger.warn("workflow.imap.attachment_skipped", {
        definitionId,
        runId,
        filename,
        mimeType: declaredMimeType,
        sizeBytes,
        reason
      });
    };

    if (sizeBytes === 0) {
      recordSkip("Attachment is empty");
      continue;
    }

    if (sizeBytes > maxAttachmentBytes) {
      recordSkip(`Attachment exceeds maximum size of ${maxAttachmentBytes} bytes`);
      continue;
    }

    if (totalAcceptedBytes + sizeBytes > maxTotalBytes) {
      recordSkip(`Total attachments exceed maximum size of ${maxTotalBytes} bytes`);
      continue;
    }

    const validation = validateMediaFile(buffer, declaredMimeType);
    if (!validation.ok || !validation.mimeType) {
      recordSkip(validation.error ?? `Unsupported attachment MIME type: ${declaredMimeType}`);
      continue;
    }

    try {
      const uploaded = await uploadMedia({
        buffer,
        declaredMimeType: validation.mimeType,
        alt: filename,
        actorId: "system"
      });
      totalAcceptedBytes += sizeBytes;
      attachments.push({
        mediaId: uploaded.id,
        filename,
        mimeType: validation.mimeType,
        sizeBytes
      });
      mediaIds.push(uploaded.id);
    } catch (error) {
      recordSkip(error instanceof Error ? error.message : String(error));
    }
  }

  return { attachments, skippedAttachments, mediaIds };
}

export function createImapAttachmentHook(
  options: CreateImapAttachmentHookOptions
): ImapAttachmentHook {
  return async (input) => {
    const result = await ingestImapAttachments({
      ctx: input.ctx,
      parsed: input.parsed,
      runId: input.runId,
      definitionId: input.definitionId,
      uploadMedia: options.uploadMedia,
      maxAttachmentBytes: options.maxAttachmentBytes,
      maxTotalBytes: options.maxTotalBytes
    });

    if (options.runs) {
      const existing = await options.runs.getById(input.runId);
      if (existing) {
        const nextContext: Record<string, unknown> = {
          ...(existing.context ?? {}),
          attachments: result.attachments,
          skippedAttachments: result.skippedAttachments,
          mediaIds: result.mediaIds
        };
        await options.runs.updateState(input.runId, { context: nextContext });
      }
    }

    return result.mediaIds;
  };
}
