import type { MediaDto } from "./media.dto.ts";

export interface TermDto {
  id?: string;
  taxonomy: string;
  slug: string;
  name: string;
  description: string;
  parentId: string | null;
  coverMediaId: string | null;
  cover?: MediaDto | null;
  articleCount?: number;
  createdAt: Date;
  updatedAt: Date;
}
