import type { TermDto } from "./term.dto.ts";

export type MediaTermSummaryDto = Pick<TermDto, "id" | "taxonomy" | "slug" | "name">;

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
  updatedAt: string;
  termIds: string[];
  terms?: MediaTermSummaryDto[];
}
