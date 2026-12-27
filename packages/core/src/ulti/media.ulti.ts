export type AllowedMediaMimeType =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "image/gif"
  | "application/pdf";

export interface ImageDimensions {
  width: number | null;
  height: number | null;
}

export interface MediaValidationResult {
  ok: boolean;
  mimeType?: AllowedMediaMimeType;
  extension?: string;
  dimensions?: ImageDimensions;
  error?: string;
}

const MIME_EXTENSIONS: Record<AllowedMediaMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf"
};

function matchesMagicBytes(buffer: Buffer, mimeType: AllowedMediaMimeType): boolean {
  switch (mimeType) {
    case "image/png":
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case "image/jpeg":
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case "image/gif": {
      if (buffer.length < 6) return false;
      const sig = buffer.subarray(0, 6).toString("ascii");
      return sig === "GIF87a" || sig === "GIF89a";
    }
    case "image/webp":
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP"
      );
    case "application/pdf":
      return buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
    default:
      return false;
  }
}

export function parseImageDimensions(buffer: Buffer, mimeType: string): ImageDimensions {
  if (mimeType === "image/png") {
    if (buffer.length >= 24 && buffer.subarray(12, 16).toString("ascii") === "IHDR") {
      return {
        width: buffer.readUInt32BE(16),
        height: buffer.readUInt32BE(20)
      };
    }
    return { width: null, height: null };
  }

  if (mimeType === "image/gif") {
    if (buffer.length >= 10) {
      return {
        width: buffer.readUInt16LE(6),
        height: buffer.readUInt16LE(8)
      };
    }
    return { width: null, height: null };
  }

  if (mimeType === "image/jpeg") {
    let offset = 2;
    while (offset + 8 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === 0xc0 || marker === 0xc2) {
        return {
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7)
        };
      }
      if (marker === 0xd8 || marker === 0xd9) {
        offset += 2;
        continue;
      }
      const segmentLength = buffer.readUInt16BE(offset + 2);
      if (segmentLength < 2) {
        break;
      }
      offset += 2 + segmentLength;
    }
    return { width: null, height: null };
  }

  if (mimeType === "image/webp" && buffer.length >= 30) {
    const chunkType = buffer.subarray(12, 16).toString("ascii");
    if (chunkType === "VP8X") {
      const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
      const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
      return { width, height };
    }
    if (chunkType === "VP8 " && buffer.length >= 30) {
      return {
        width: buffer.readUInt16LE(26) & 0x3fff,
        height: buffer.readUInt16LE(28) & 0x3fff
      };
    }
    if (chunkType === "VP8L" && buffer.length >= 25) {
      const b0 = buffer[21];
      const b1 = buffer[22];
      const b2 = buffer[23];
      const b3 = buffer[24];
      const width = 1 + (b0 | ((b1 & 0x3f) << 8));
      const height = 1 + (((b1 & 0xc0) >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10));
      return { width, height };
    }
  }

  return { width: null, height: null };
}

export function validateMediaFile(buffer: Buffer, declaredMimeType: string): MediaValidationResult {
  const mimeType = declaredMimeType.trim().toLowerCase();
  if (!(mimeType in MIME_EXTENSIONS)) {
    return {
      ok: false,
      error: `Unsupported media MIME type: ${declaredMimeType}`
    };
  }

  const allowedMime = mimeType as AllowedMediaMimeType;
  if (!matchesMagicBytes(buffer, allowedMime)) {
    return {
      ok: false,
      error: `File signature does not match declared MIME type: ${declaredMimeType}`
    };
  }

  return {
    ok: true,
    mimeType: allowedMime,
    extension: MIME_EXTENSIONS[allowedMime],
    dimensions: parseImageDimensions(buffer, allowedMime)
  };
}
