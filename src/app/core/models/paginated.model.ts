export interface Pagination {
  total: number;
  per_page: number;
  current_page: number;
  last_page: number;
  from: number | null;
  to: number | null;
}

export interface Paginated<T> {
  items: T[];
  pagination: Pagination;
}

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
  return {
    items: raw?.data ?? raw?.items ?? [],
    pagination: raw?.pagination ?? {
      total: 0,
      per_page: 15,
      current_page: 1,
      last_page: 1,
      from: null,
      to: null,
    },
  };
}
