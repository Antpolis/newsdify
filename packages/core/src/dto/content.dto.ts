import type { MediaDto } from "./media.dto.ts";
import type { TermDto } from "./term.dto.ts";

export interface ContentTermDto extends TermDto {
  isPrimary: boolean;
}

export interface ContentMediaDto extends MediaDto {
  role: string;
  position: number;
}

export interface ContentDto {
  id: string;
  type: string;
  locale: string;
  translationGroupId: string | null;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  bodyText: string;
  status: string;
  authorId: string | null;
  coverMediaId: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  terms?: ContentTermDto[];
  media?: ContentMediaDto[];
}
