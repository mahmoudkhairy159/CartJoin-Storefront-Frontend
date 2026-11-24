import { ParamMap, Params } from '@angular/router';

import { SHOP_PAGE_SIZE } from '@core/seo/storefront-seo.mjs';
import { ProductListFilters } from '@domain/models/catalog.model';

export type ShopSort = NonNullable<ProductListFilters['sort']>;

export const SHOP_SORTS: readonly { value: ShopSort; labelKey: string }[] = [
  { value: 'relevance', labelKey: 'shop.sortRelevance' },
  { value: 'newest', labelKey: 'shop.sortNewest' },
  { value: 'price_asc', labelKey: 'buyerPrices.sortCatalogLow' },
  { value: 'price_desc', labelKey: 'buyerPrices.sortCatalogHigh' },
  { value: 'popular', labelKey: 'shop.sortPopular' },
];

/** Minimum-rating options offered by the rating radio group (`null` = any). */
export const SHOP_RATINGS: readonly (number | null)[] = [null, 4, 3, 2];

export { SHOP_PAGE_SIZE };

/** Multi-value filters: OR inside a filter, AND across filters. */
export type ShopIdKey = 'categoryIds' | 'brandIds' | 'vendorIds' | 'attributeValueIds';

/** URL param name for each multi-value filter (`?brandId=1&brandId=3`). */
export const ID_PARAMS: Record<ShopIdKey, string> = {
  categoryIds: 'categoryId',
  brandIds: 'brandId',
  vendorIds: 'vendorId',
  attributeValueIds: 'attributeValueId',
};

/**
 * URL-facing filter state
 * (`/shop?search=&categoryId=1&categoryId=4&brandId=3&minPrice=&sort=&inStock=1&page=`).
 */
export interface ShopFilters {
  search: string | null;
  categoryIds: readonly number[];
  brandIds: readonly number[];
  vendorIds: readonly number[];
  attributeValueIds: readonly number[];
  minRating: number | null;
  minPrice: string | null;
  maxPrice: string | null;
  inStock: boolean;
  sort: ShopSort;
  page: number;
}

export type ShopFilterPatch = Partial<Omit<ShopFilters, 'page'>> & { page?: number | null };

export const EMPTY_FILTERS: ShopFilters = {
  search: null,
  categoryIds: [],
  brandIds: [],
  vendorIds: [],
  attributeValueIds: [],
  minRating: null,
  minPrice: null,
  maxPrice: null,
  inStock: false,
  sort: 'relevance',
  page: 1,
};

/**
 * Reads repeated params (`brandId=1&brandId=3`), the bracket form
 * (`brandId[]=1`) and legacy single links (`brandId=4`) alike.
 */
export function filtersFromParams(params: ParamMap): ShopFilters {
  const sortParam = params.get('sort');
  const sort = SHOP_SORTS.some((s) => s.value === sortParam) ? (sortParam as ShopSort) : 'relevance';
  const ids = (name: string) => toIds([...params.getAll(name), ...params.getAll(`${name}[]`)]);
  const rating = toInt(params.get('minRating'));
  return {
    search: params.get('search')?.trim() || null,
    categoryIds: ids(ID_PARAMS.categoryIds),
    brandIds: ids(ID_PARAMS.brandIds),
    vendorIds: ids(ID_PARAMS.vendorIds),
    attributeValueIds: ids(ID_PARAMS.attributeValueIds),
    minRating: rating && rating <= 5 ? rating : null,
    minPrice: cleanMoney(params.get('minPrice')),
    maxPrice: cleanMoney(params.get('maxPrice')),
    inStock: params.get('inStock') === '1' || params.get('inStock') === 'true',
    sort,
    page: Math.max(1, toInt(params.get('page')) ?? 1),
  };
}

/** Query params for the router: unset values are dropped and arrays repeat the key. */
export function filtersToParams(filters: ShopFilters): Params {
  const list = (ids: readonly number[]) => (ids.length ? [...ids] : null);
  return {
    search: filters.search || null,
    categoryId: list(filters.categoryIds),
    brandId: list(filters.brandIds),
    vendorId: list(filters.vendorIds),
    attributeValueId: list(filters.attributeValueIds),
    minRating: filters.minRating ?? null,
    minPrice: filters.minPrice ?? null,
    maxPrice: filters.maxPrice ?? null,
    inStock: filters.inStock ? 1 : null,
    sort: filters.sort === 'relevance' ? null : filters.sort,
    page: filters.page > 1 ? filters.page : null,
    // Legacy bracket keys are folded into the plain ones above.
    'categoryId[]': null,
    'brandId[]': null,
    'vendorId[]': null,
    'attributeValueId[]': null,
  };
}

export function filtersToRequest(filters: ShopFilters, page = filters.page): ProductListFilters {
  const ids = (list: readonly number[]) => (list.length ? list : undefined);
  return {
    search: filters.search ?? undefined,
    categoryId: ids(filters.categoryIds),
    brandId: ids(filters.brandIds),
    vendorId: ids(filters.vendorIds),
    attributeValueId: ids(filters.attributeValueIds),
    minRating: filters.minRating ?? undefined,
    minPrice: filters.minPrice ?? undefined,
    maxPrice: filters.maxPrice ?? undefined,
    inStock: filters.inStock ? true : undefined,
    sort: filters.sort === 'relevance' ? undefined : filters.sort,
    page,
    per_page: SHOP_PAGE_SIZE,
  };
}

/** Everything except the page number: a change here resets the result list. */
export function filterKey(filters: ShopFilters): string {
  const { page: _page, ...rest } = filters;
  return JSON.stringify(rest);
}

/** Number of active refinements (search and sort excluded) for the "Filters (n)" button. */
export function activeFilterCount(filters: ShopFilters): number {
  return (
    filters.categoryIds.length +
    filters.brandIds.length +
    filters.vendorIds.length +
    filters.attributeValueIds.length +
    (filters.minRating ? 1 : 0) +
    (filters.minPrice || filters.maxPrice ? 1 : 0) +
    (filters.inStock ? 1 : 0)
  );
}

export function toggleId(ids: readonly number[], id: number): number[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/* ---------- price ---------- */

export interface PriceLimits {
  min: number;
  max: number;
}

/**
 * Normalises a typed or dragged price range against the catalogue limits:
 * values are clamped into the limits, swapped when min > max, and a bound that
 * sits on its limit is dropped (the range is then open on that side).
 * Returns DECIMAL strings for the URL; integers stay integers.
 */
export function clampPriceRange(
  min: string | number | null,
  max: string | number | null,
  limits: PriceLimits | null,
): { minPrice: string | null; maxPrice: string | null } {
  let lo = toMoney(min);
  let hi = toMoney(max);
  if (limits) {
    if (lo !== null) lo = Math.min(Math.max(lo, limits.min), limits.max);
    if (hi !== null) hi = Math.min(Math.max(hi, limits.min), limits.max);
  }
  if (lo !== null && hi !== null && lo > hi) {
    [lo, hi] = [hi, lo];
  }
  if (limits) {
    if (lo !== null && lo <= limits.min) lo = null;
    if (hi !== null && hi >= limits.max) hi = null;
  }
  return { minPrice: formatMoney(lo), maxPrice: formatMoney(hi) };
}

function toMoney(value: string | number | null): number | null {
  if (value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim().replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

function formatMoney(value: number | null): string | null {
  if (value === null) return null;
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/* ---------- parsing ---------- */

function toIds(values: readonly string[]): number[] {
  const out: number[] = [];
  for (const raw of values) {
    for (const part of raw.split(',')) {
      const n = toInt(part);
      if (n !== null && !out.includes(n)) out.push(n);
    }
  }
  return out;
}

function toInt(value: string | null): number | null {
  if (value === null || value.trim() === '') {
    return null;
  }
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Keeps the DECIMAL string as typed (digits + optional 2dp) and never floats it. */
function cleanMoney(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  return /^\d+(\.\d{1,2})?$/.test(trimmed) ? trimmed : null;
}
