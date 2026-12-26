import type { TermDto } from "./term.dto.ts";

export interface MediaDto {
  id: string;
  path: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  alt: string;
  createdAt: string;
  termIds: string[];
  terms?: TermDto[];
}
