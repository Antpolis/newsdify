import type { MediaDto } from "./media.dto.ts";

export interface TermDto {
  id?: string;
  taxonomy: string;
  locale: string;
  translationGroupId: string | null;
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
