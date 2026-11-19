import { ParamMap, Params } from '@angular/router';

import { ProductListFilters } from '@domain/models/catalog.model';

export type ShopSort = NonNullable<ProductListFilters['sort']>;

export const SHOP_SORTS: readonly { value: ShopSort; labelKey: string }[] = [
  { value: 'relevance', labelKey: 'shop.sortRelevance' },
  { value: 'newest', labelKey: 'shop.sortNewest' },
  { value: 'price_asc', labelKey: 'buyerPrices.sortCatalogLow' },
  { value: 'price_desc', labelKey: 'buyerPrices.sortCatalogHigh' },
  { value: 'popular', labelKey: 'shop.sortPopular' },
];

export const SHOP_PAGE_SIZE = 24;

/** URL-facing filter state (`/shop?search=&categoryId=&vendorId=&sort=&inStock=1&page=`). */
export interface ShopFilters {
  search: string | null;
  categoryId: number | null;
  brandId: number | null;
  attributeValueId: number | null;
  minRating: number | null;
  vendorId: number | null;
  minPrice: string | null;
  maxPrice: string | null;
  inStock: boolean;
  sort: ShopSort;
  page: number;
}

export type ShopFilterPatch = Partial<Omit<ShopFilters, 'page'>> & { page?: number | null };

export function filtersFromParams(params: ParamMap): ShopFilters {
  const sortParam = params.get('sort');
  const sort = SHOP_SORTS.some((s) => s.value === sortParam) ? (sortParam as ShopSort) : 'relevance';
  return {
    search: params.get('search') || null,
    categoryId: toInt(params.get('categoryId')),
    brandId: toInt(params.get('brandId')),
    attributeValueId: toInt(params.get('attributeValueId')),
    minRating: toInt(params.get('minRating')),
    vendorId: toInt(params.get('vendorId')),
    minPrice: cleanMoney(params.get('minPrice')),
    maxPrice: cleanMoney(params.get('maxPrice')),
    inStock: params.get('inStock') === '1' || params.get('inStock') === 'true',
    sort,
    page: Math.max(1, toInt(params.get('page')) ?? 1),
  };
}

/** Query params for the router: unset values are dropped so the URL stays tidy. */
export function filtersToParams(filters: ShopFilters): Params {
  return {
    search: filters.search || null,
    categoryId: filters.categoryId ?? null,
    brandId: filters.brandId ?? null,
    attributeValueId: filters.attributeValueId ?? null,
    minRating: filters.minRating ?? null,
    vendorId: filters.vendorId ?? null,
    minPrice: filters.minPrice ?? null,
    maxPrice: filters.maxPrice ?? null,
    inStock: filters.inStock ? 1 : null,
    sort: filters.sort === 'relevance' ? null : filters.sort,
    page: filters.page > 1 ? filters.page : null,
  };
}

export function filtersToRequest(filters: ShopFilters, page = filters.page): ProductListFilters {
  return {
    search: filters.search ?? undefined,
    categoryId: filters.categoryId ?? undefined,
    brandId: filters.brandId ?? undefined,
    attributeValueId: filters.attributeValueId ?? undefined,
    minRating: filters.minRating ?? undefined,
    vendorId: filters.vendorId ?? undefined,
    minPrice: filters.minPrice ?? undefined,
    maxPrice: filters.maxPrice ?? undefined,
    inStock: filters.inStock ? true : undefined,
    sort: filters.sort,
    page,
    per_page: SHOP_PAGE_SIZE,
  };
}

/** Everything except the page number: a change here resets the result list. */
export function filterKey(filters: ShopFilters): string {
  const { page: _page, ...rest } = filters;
  return JSON.stringify(rest);
}

function toInt(value: string | null): number | null {
  if (value === null || value === '') {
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
