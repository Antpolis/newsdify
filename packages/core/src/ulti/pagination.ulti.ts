export const DEFAULT_PAGE = 1;
export const DEFAULT_PER_PAGE = 25;
export const MAX_PER_PAGE = 100;

export interface PaginationParams {
  page: number;
  perPage: number;
  offset: number;
}

export interface PaginationMeta {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}

function parsePositiveInt(raw: unknown, fallback: number): number {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 1) {
      return fallback;
    }
    return Math.floor(raw);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      return fallback;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      return fallback;
    }
    return parsed;
  }
  return fallback;
}

export function parsePaginationQuery(query: {
  page?: unknown;
  perPage?: unknown;
}): PaginationParams {
  const page = parsePositiveInt(query.page, DEFAULT_PAGE);
  const rawPerPage = parsePositiveInt(query.perPage, DEFAULT_PER_PAGE);
  const perPage = Math.min(MAX_PER_PAGE, rawPerPage);
  const offset = (page - 1) * perPage;
  return { page, perPage, offset };
}

export function buildPaginationMeta(
  page: number,
  perPage: number,
  total: number
): PaginationMeta {
  const safeTotal = Math.max(0, Math.floor(total));
  const safePerPage = Math.min(MAX_PER_PAGE, Math.max(1, Math.floor(perPage)));
  const safePage = Math.max(1, Math.floor(page));
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePerPage));
  return {
    page: safePage,
    perPage: safePerPage,
    total: safeTotal,
    totalPages
  };
}
