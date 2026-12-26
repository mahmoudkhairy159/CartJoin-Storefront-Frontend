import { HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { offsetPageParams } from '@cartjoin/dashboard-core/pagination';
import { EMPTY, Observable, defer, expand, map, reduce, tap, timeout } from 'rxjs';

import { INLINE_REQUEST_ERRORS, SILENT_BACKGROUND_REQUEST, SKIP_LEGACY_SESSION_ID } from '@core/interceptors/api-request';
import { Paginated, Pagination, RawPaginated, normalizePaginated } from '@core/models/paginated.model';
import type { SeoMetadata } from '@core/seo/storefront-seo.mjs';
import {
  Brand,
  BuyerDisplayQuote,
  Category,
  FlashSale,
  PriceQuote,
  IdFilter,
  Product,
  ProductFacets,
  ProductListFilters,
  RatingSummary,
  RecommendationRail,
  RecommendedProduct,
  Vendor,
  VendorAddress,
} from '@domain/models/catalog.model';
import { Currency } from '@domain/models/customer.model';
import { ProductQuestion, Review } from '@domain/models/engagement.model';
import {
  Branch,
  Faq,
  FaqCategory,
  FaqHelpfulness,
  StorefrontProduct,
} from '@domain/models/storefront.model';
import { ApiClient, QueryParams } from './api-client.service';
import { ReferenceApi } from './reference.api';

export interface ReviewListFilters {
  rating?: number;
  maximumRating?: number;
  hasPhotos?: boolean;
  isVerifiedPurchase?: boolean;
  search?: string;
  page?: number;
  per_page?: number;
}

/**
 * Catalog surface of the `user-api` guard: storefront products, PDP data,
 * recommendations, reviews, questions and customer-facing directories.
 */
@Injectable({ providedIn: 'root' })
export class CatalogApi {
  private readonly api = inject(ApiClient);
  private readonly reference = inject(ReferenceApi);

  /* ---------- public ---------- */

  /** `GET storefront/facets`: attribute-value counts, rating buckets and the price range for a filter set. */
  facets(filters: ProductListFilters): Observable<ProductFacets | undefined> {
    return this.api.get<ProductFacets>('storefront/facets', { params: productParams(filters) });
  }

  /** `GET storefront/products` (tenant-scoped, filterable, max 48 per page). */
  products(filters: ProductListFilters = {}, measurementHeaders?: Record<string, string>): Observable<Paginated<Product> & { seo?: SeoMetadata; searchClickProof?: string }> {
    return this.api.get<RawPaginated<Product> & { seo?: SeoMetadata; search_click_proof?: string }>('storefront/products', {
      params: productParams(filters),
      headers: measurementHeaders,
    }).pipe(map((payload) => ({
      ...normalizePaginated(payload),
      seo: payload?.seo,
      searchClickProof: payload?.search_click_proof,
    })));
  }

  /**
   * `GET storefront/products/{slug}` (404 for unknown or cross-tenant slugs).
   * Preserve the flat product interface and attach the merchandising shipped
   * alongside it in the composed response.
   */
  product(slug: string, context?: HttpContext): Observable<StorefrontProduct | undefined> {
    return this.api
      .get<StorefrontProduct | ({ product: Product | null } & Pick<StorefrontProduct, 'seo' | 'banners' | 'banner_schedule'>)>(
        `storefront/products/${encodeURIComponent(slug)}`,
        { context },
      )
      .pipe(
        map((payload) => {
          if (!payload || !('product' in payload)) return payload;
          const { product, seo, banners, banner_schedule } = payload;
          return product ? { ...product, seo: seo ?? product.seo, banners, banner_schedule } : undefined;
        }),
      );
  }

  /** `GET search/products?q=` */
  search(q: string, filters: ProductListFilters = {}): Observable<Paginated<Product>> {
    return this.api.list<Product>('search/products', { params: { ...productParams(filters), q } });
  }

  flashSale(): Observable<FlashSale | null> {
    return this.flashSales('active').pipe(map((page) => page.items.find((sale) => sale.products?.length) ?? null));
  }

  flashSales(phase: 'active' | 'upcoming', page = 1): Observable<Paginated<FlashSale>> {
    return this.api.list<FlashSale>(`flash-sales/${phase}`, { params: { page } });
  }

  flashCampaign(slug: string, page = 1): Observable<FlashSale | undefined> {
    return this.api.get<FlashSale>(`flash-sales/${encodeURIComponent(slug)}`, {
      params: { products_page: page },
    });
  }

  flashReminder(id: number, subscribed?: boolean): Observable<{ subscribed: boolean } | undefined> {
    const path = `flash-sales/${id}/reminder`;
    if (subscribed === undefined) return this.api.get<{ subscribed: boolean }>(path);
    return subscribed
      ? this.api.put<{ subscribed: boolean }>(path, {})
      : this.api.delete<{ subscribed: boolean }>(path);
  }

  /** The signed-in shopper can still cancel an existing watch after restock. */
  stockWatch(variantId: number, watching?: boolean): Observable<{ watching: boolean } | undefined> {
    const path = `storefront/stock-watches/${variantId}`;
    const method = watching === undefined ? 'GET' : watching ? 'PUT' : 'DELETE';
    const context = new HttpContext().set(INLINE_REQUEST_ERRORS, true);
    return this.api.request<{ watching: boolean }>(method, path, { context })
      .pipe(timeout({ first: 10_000 }));
  }

  /**
   * `GET products/{id}/related` — the backend may answer either a bare list /
   * paginated envelope or a recommendation rail `{ rail, rail_key, rail_label,
   * products }`; both unwrap to the product array.
   */
  related(productId: number): Observable<Product[]> {
    return this.api
      .get<Product[] | RawPaginated<Product> | { products?: Product[] }>(`products/${productId}/related`)
      .pipe(map(toArrayOrRail));
  }

  /** `GET products/{id}/frequently-bought-together` — same shapes as `related`. */
  boughtTogether(productId: number): Observable<Product[]> {
    return this.api
      .get<Product[] | RawPaginated<Product> | { products?: Product[] }>(`products/${productId}/frequently-bought-together`)
      .pipe(map(toArrayOrRail));
  }

  /** `GET recommendations/trending` (a rail `{ rail_key, rail_label, products }` or a bare list). */
  trending(): Observable<RecommendedProduct[]> {
    return this.api
      .get<RecommendationRail | RecommendedProduct[] | RawPaginated<RecommendedProduct>>('recommendations/trending')
      .pipe(map(railProducts));
  }

  /** `GET recommendations/recently-viewed` (keyed by session or customer). */
  recentlyViewed(): Observable<RecommendedProduct[]> {
    return this.api
      .get<RecommendationRail | RecommendedProduct[] | RawPaginated<RecommendedProduct>>(
        'recommendations/recently-viewed',
      )
      .pipe(map(railProducts));
  }

  /** `POST products/{id}/track-view` answers 202; fire and forget. */
  trackView(productId: number): Observable<unknown> {
    return this.api.post<unknown>(`products/${productId}/track-view`);
  }

  reviews(productId: number, filters: ReviewListFilters = {}): Observable<Paginated<Review>> {
    return this.api.list<Review>(`products/${productId}/reviews`, {
      params: {
        rating: filters.rating,
        maximumRating: filters.maximumRating,
        hasPhotos: filters.hasPhotos ? 1 : undefined,
        isVerifiedPurchase:
          filters.isVerifiedPurchase === undefined ? undefined : filters.isVerifiedPurchase ? 1 : 0,
        search: filters.search,
        page: filters.page,
        per_page: filters.per_page,
      },
    });
  }

  reviewSummary(productId: number): Observable<RatingSummary | undefined> {
    return this.api.get<RatingSummary>(`products/${productId}/reviews/summary`);
  }

  questions(productId: number): Observable<Paginated<ProductQuestion>> {
    return this.api.list<ProductQuestion>(`products/${productId}/questions`);
  }

  /** `GET products/{variant}/price-quote?quantity&coupon_code` */
  priceQuote(variantId: number, quantity = 1, couponCode?: string): Observable<PriceQuote | undefined> {
    return this.api.get<PriceQuote>(`products/${variantId}/price-quote`, {
      params: { quantity, coupon_code: couponCode },
    });
  }

  displayQuote(
    variantId: number,
    quantity: number,
    currencyId: number | null,
  ): Observable<BuyerDisplayQuote | undefined> {
    return this.api.get<BuyerDisplayQuote>(`products/${variantId}/price-quote`, {
      params: { mode: 'display', quantity, currency_id: currencyId },
      context: this.priceRequestContext(),
    });
  }

  displayQuotes(variantIds: number[], currencyId: number | null): Observable<BuyerDisplayQuote[]> {
    return this.api
      .post<{ quotes: BuyerDisplayQuote[] }>(
        'price-quotes/display',
        { variant_ids: variantIds, quantity: 1 },
        { params: { currency_id: currencyId }, context: this.priceRequestContext() },
      )
      .pipe(map((response) => response?.quotes ?? []));
  }

  private priceRequestContext(): HttpContext {
    return new HttpContext().set(SILENT_BACKGROUND_REQUEST, true).set(SKIP_LEGACY_SESSION_ID, true);
  }

  /** `GET tenant-branches` */
  branches(page: number): Observable<Paginated<Branch>> {
    return this.reference.branches(page);
  }

  /** The profile selector needs every active currency, including later pages. */
  currencies(): Observable<Currency[]> {
    return defer(() => {
      let first: Pagination | undefined;
      const ids = new Set<number>();
      return collectPages((page) => this.reference.currencyPage(page).pipe(
        tap(({ items, pagination }) => {
          first ??= pagination;
          // Valid individual pages can still come from different versions of the catalogue.
          if (pagination.total !== first.total || pagination.per_page !== first.per_page
            || items.some(({ id }) => ids.has(id))) {
            this.reference.invalidateCurrencyPages();
            throw new Error('Currency catalogue changed while loading');
          }
          for (const { id } of items) ids.add(id);
        }),
      ));
    });
  }

  /* ---------- directories ---------- */

  categoriesTree(parentId?: number, page = 1, perPage = 20): Observable<Paginated<Category>> {
    const params = { parent_id: parentId, ...offsetPageParams(page, perPage) };
    return this.reference.read('catalog-categories', { representation: 'tree', ...params }, () =>
      this.api.list<Category>('category/categories/tree', { params }),
    );
  }

  category(id: number): Observable<Category | undefined> {
    return this.reference.read('catalog-categories', { id }, () =>
      this.api.get<Category>(`category/categories/${id}`),
    );
  }

  /** Read active category pages and assemble their parent relationships in one pass. */
  categoryTreeAll(): Observable<Category[]> {
    return collectPages((page) => {
      const params = offsetPageParams(page, 100);
      return this.reference.read('catalog-categories', { representation: 'flat', ...params }, () =>
        this.api.list<Category>('category/categories', { params }),
      );
    }).pipe(map((items) => {
      const nodes = new Map<number, Category & { children: Category[] }>();
      const roots: Category[] = [];
      for (const category of items) {
        nodes.set(category.id, { ...category, children: [] });
      }
      const sorted = [...nodes.values()].sort(
        (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id - b.id,
      );
      for (const category of sorted) {
        if (category.parent_id == null) {
          roots.push(category);
        } else {
          nodes.get(category.parent_id)?.children.push(category);
        }
      }
      return roots;
    }));
  }

  allBrands(): Observable<Brand[]> {
    return collectPages((page) => this.brands({ ...offsetPageParams(page, 100), sort: 'name' }));
  }

  /** `GET brands` */
  brands(params: QueryParams = {}): Observable<Paginated<Brand>> {
    return this.api.list<Brand>('brands', { params: { per_page: 24, ...params } });
  }

  /** `GET vendors?search=`: vendors approved on this tenant. */
  vendors(search?: string, params: QueryParams = {}): Observable<Paginated<Vendor>> {
    return this.api.list<Vendor>('vendors', { params: { search, per_page: 20, ...params } });
  }

  allVendors(): Observable<Vendor[]> {
    return collectPages((page) => this.vendors(undefined, offsetPageParams(page, 100)));
  }

  /** `GET vendors/slug/{slug}` */
  vendorBySlug(slug: string): Observable<Vendor | undefined> {
    return this.api.get<Vendor>(`vendors/slug/${encodeURIComponent(slug)}`);
  }

  /** `GET vendor-addresses?vendor_id=` */
  vendorAddresses(vendorId: number): Observable<VendorAddress[]> {
    return this.api
      .get<VendorAddress[] | RawPaginated<VendorAddress>>('vendor-addresses', { params: { vendor_id: vendorId } })
      .pipe(map(toArray));
  }

  faqCategories(page: number): Observable<Paginated<FaqCategory>> {
    return this.api.list<FaqCategory>('faq-categories', { params: offsetPageParams(page, 12) });
  }

  faqs(page: number, categoryId?: number, search?: string): Observable<Paginated<Faq>> {
    return this.api.list<Faq>('faqs', {
      params: { ...offsetPageParams(page, 12), category_id: categoryId, search },
    });
  }

  faq(id: number): Observable<Faq | undefined> {
    return this.api.get<Faq>(`faqs/${id}`);
  }

  voteOnFaq(id: number, helpful: 0 | 1): Observable<FaqHelpfulness | undefined> {
    return this.api.put<FaqHelpfulness>(`faqs/${id}/helpfulness`, { helpful });
  }

  /** `POST products/{product}/questions` (auth) */
  askQuestion(productId: number, question: string): Observable<ProductQuestion | undefined> {
    return this.api.post<ProductQuestion>(`products/${productId}/questions`, { question });
  }

  /** `POST products/{product}/reviews/{review}/vote` (auth) */
  vote(productId: number, reviewId: number, helpful = true): Observable<Review | undefined> {
    return this.api.post<Review>(`products/${productId}/reviews/${reviewId}/vote`, {
      is_helpful: helpful ? 1 : 0,
    });
  }

  reportReview(productId: number, reviewId: number, reason: number) {
    return this.api.post(`products/${productId}/reviews/${reviewId}/reports`, { reason });
  }
}

/* ---------- helpers ---------- */

function collectPages<T>(load: (page: number) => Observable<Paginated<T>>): Observable<T[]> {
  return load(1).pipe(
    expand(({ pagination }) => pagination.current_page < pagination.last_page
      ? load(pagination.current_page + 1)
      : EMPTY),
    reduce((items, page) => {
      items.push(...page.items);
      return items;
    }, [] as T[]),
  );
}

function productParams(filters: ProductListFilters): QueryParams {
  return {
    search: filters.search,
    categoryId: idParam(filters.categoryId),
    brandId: idParam(filters.brandId),
    attributeValueId: idParam(filters.attributeValueId),
    minRating: filters.minRating,
    vendorId: idParam(filters.vendorId),
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    inStock: filters.inStock === undefined ? undefined : filters.inStock ? 1 : 0,
    sort: filters.sort,
    page: filters.page,
    per_page: filters.per_page === undefined ? undefined : Math.min(48, filters.per_page),
  };
}

/**
 * One id goes out as `brandId=4`; several as repeated `brandId[]=1&brandId[]=3`
 * (`toHttpParams` appends arrays with the `[]` suffix).
 */
export function idParam(value: IdFilter | undefined): number | readonly number[] | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'number') return value;
  if (!value.length) return undefined;
  return value.length === 1 ? value[0] : value;
}

/** Accepts a bare array or either list envelope and always yields an array. */
export function toArray<T>(raw: T[] | RawPaginated<T> | undefined | null): T[] {
  if (!raw) {
    return [];
  }
  if (Array.isArray(raw)) {
    return raw;
  }
  return normalizePaginated(raw).items;
}

/**
 * Same contract as `toArray`, plus the recommendation-rail envelope
 * `{ rail, rail_key, rail_label, products }` some user-api rails answer with.
 */
export function toArrayOrRail<T>(raw: T[] | RawPaginated<T> | { products?: T[] } | undefined | null): T[] {
  if (!raw) {
    return [];
  }
  if (Array.isArray(raw)) {
    return raw;
  }
  if ('products' in raw) {
    return raw.products ?? [];
  }
  return normalizePaginated(raw as RawPaginated<T>).items;
}

function railProducts(
  raw: RecommendationRail | RecommendedProduct[] | RawPaginated<RecommendedProduct> | undefined,
): RecommendedProduct[] {
  if (!raw) {
    return [];
  }
  if (Array.isArray(raw)) {
    return raw;
  }
  if ('products' in raw) {
    return raw.products ?? [];
  }
  return normalizePaginated(raw).items;
}
