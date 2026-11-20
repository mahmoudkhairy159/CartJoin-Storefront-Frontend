import { Paginated, Pagination, normalizePaginationEnvelope } from '@cartjoin/dashboard-core/pagination';
export type { Paginated, Pagination, CursorPaginated, CursorPagination, CursorToken } from '@cartjoin/dashboard-core/pagination';

/**
 * Raw list envelopes as the backend emits them. Most lists are
 * `{ data: T[], pagination }`; notifications and loyalty transactions use
 * `{ items: T[], pagination }`. `normalizePaginated` folds both into
 * `Paginated<T>` so features never branch on the shape.
 */
export interface RawPaginated<T> {
  data?: T[];
  items?: T[];
  pagination: Pagination;
}

export function normalizePaginated<T>(raw: RawPaginated<T> | undefined): Paginated<T> {
  const normalized = normalizePaginationEnvelope(raw) as Paginated<T> | undefined;
  return {
    items: normalized?.items ?? raw?.data ?? raw?.items ?? [],
    pagination: normalized?.pagination ?? {
      total: 0,
      per_page: 15,
      current_page: 1,
      last_page: 1,
      from: null,
      to: null,
    },
  };
}
