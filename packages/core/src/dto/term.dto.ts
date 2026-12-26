export interface TermDto {
  id?: string;
  taxonomy: string;
  slug: string;
  name: string;
  description: string;
  parentId: string | null;
  coverMediaId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
