import { HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { offsetPageParams } from '@cartjoin/dashboard-core/pagination';
import { Observable, map } from 'rxjs';

import { SILENT_BACKGROUND_REQUEST, SKIP_LEGACY_SESSION_ID } from '@core/interceptors/api-request';
import { Paginated, RawPaginated, normalizePaginated } from '@core/models/paginated.model';
import {
  Brand,
  BuyerDisplayQuote,
  Category,
  FlashSale,
  PriceQuote,
  Product,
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
 * recommendations, reviews/Q&A and the auth-gated directories (categories,
 * brands, vendors, FAQs). Callers own the auth branch: the gated endpoints
 * answer 401 for guests, so components check `SessionStore.isAuthenticated()`
 * before calling them and show a sign-in nudge otherwise.
 */
@Injectable({ providedIn: 'root' })
export class CatalogApi {
  private readonly api = inject(ApiClient);
  private readonly reference = inject(ReferenceApi);

  /* ---------- public ---------- */

  /** `GET storefront/products` (tenant-scoped, filterable, max 48 per page). */
  facets(filters: ProductListFilters) {
    return this.api.get<{attributes: {id: number; label: string; count: number}[]; ratings: {score: number; count: number}[]; min_price: string | null; max_price: string | null}>('storefront/facets', {params: productParams(filters)});
  }

  products(filters: ProductListFilters = {}): Observable<Paginated<Product>> {
    return this.api.list<Product>('storefront/products', { params: productParams(filters) });
  }

  /**
   * `GET storefront/products/{slug}` (404 for unknown or cross-tenant slugs).
   * Preserve the flat product interface and attach the merchandising shipped
   * alongside it in the composed response.
   */
  product(slug: string, context?: HttpContext): Observable<StorefrontProduct | undefined> {
    return this.api
      .get<StorefrontProduct | ({ product: Product | null } & Pick<StorefrontProduct, 'banners' | 'banner_schedule'>)>(
        `storefront/products/${encodeURIComponent(slug)}`,
        { context },
      )
      .pipe(
        map((payload) => {
          if (!payload || !('product' in payload)) return payload;
          const { product, banners, banner_schedule } = payload;
          return product ? { ...product, banners, banner_schedule } : undefined;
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
  branches(): Observable<Branch[]> {
    return this.reference.branches();
  }

  /** `GET currencies` */
  currencies(): Observable<Currency[]> {
    return this.reference.currencies();
  }

  /* ---------- auth required ---------- */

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

  /** `GET brands` (auth) */
  brands(params: QueryParams = {}): Observable<Paginated<Brand>> {
    return this.api.list<Brand>('brands', { params: { per_page: 24, ...params } });
  }

  /** `GET vendors?search=` (auth): vendors approved on this tenant. */
  vendors(search?: string, params: QueryParams = {}): Observable<Paginated<Vendor>> {
    return this.api.list<Vendor>('vendors', { params: { search, per_page: 20, ...params } });
  }

  /** `GET vendors/slug/{slug}` (auth) */
  vendorBySlug(slug: string): Observable<Vendor | undefined> {
    return this.api.get<Vendor>(`vendors/slug/${encodeURIComponent(slug)}`);
  }

  /** `GET vendor-addresses?vendor_id=` (auth) */
  vendorAddresses(vendorId: number): Observable<VendorAddress[]> {
    return this.api
      .get<VendorAddress[] | RawPaginated<VendorAddress>>('vendor-addresses', { params: { vendor_id: vendorId } })
      .pipe(map(toArray));
  }

  faqCategories(page: number): Observable<Paginated<FaqCategory>> {
    return this.api.list<FaqCategory>('faq-categories', { params: offsetPageParams(page, 12) });
  }

  faqs(page: number, categoryId?: number): Observable<Paginated<Faq>> {
    return this.api.list<Faq>('faqs', {
      params: { ...offsetPageParams(page, 12), category_id: categoryId },
    });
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
}

/* ---------- helpers ---------- */

function productParams(filters: ProductListFilters): QueryParams {
  return {
    search: filters.search,
    categoryId: filters.categoryId,
    brandId: filters.brandId,
    attributeValueId: filters.attributeValueId,
    minRating: filters.minRating,
    vendorId: filters.vendorId,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    inStock: filters.inStock === undefined ? undefined : filters.inStock ? 1 : 0,
    sort: filters.sort,
    page: filters.page,
    per_page: filters.per_page === undefined ? undefined : Math.min(48, filters.per_page),
  };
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
