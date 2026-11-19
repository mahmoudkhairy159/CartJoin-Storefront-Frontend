import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { Paginated, RawPaginated, normalizePaginated } from '@core/models/paginated.model';
import {
  Brand,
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
import { Branch, ContentBlock, Faq, FaqCategory } from '@domain/models/storefront.model';
import { ApiClient, QueryParams } from './api-client.service';

export interface ReviewListFilters {
  rating?: number;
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
   * The endpoint composes a PDP bundle — `{ product, rating_summary,
   * related_products, seo, banners }` — while older callers expect the flat
   * product; unwrap `product` when the composite shape comes back.
   */
  product(slug: string): Observable<Product | undefined> {
    return this.api
      .get<Product & { product?: Product }>(`storefront/products/${encodeURIComponent(slug)}`)
      .pipe(map((payload) => (payload && typeof payload === 'object' && 'product' in payload ? (payload.product as Product) : payload)));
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

  /** `GET tenant-branches` */
  branches(): Observable<Branch[]> {
    return this.api.get<Branch[] | RawPaginated<Branch>>('tenant-branches').pipe(map(toArray));
  }

  /** `GET cms/content-blocks` */
  contentBlocks(): Observable<ContentBlock[]> {
    return this.api.get<ContentBlock[] | RawPaginated<ContentBlock>>('cms/content-blocks').pipe(map(toArray));
  }

  /** `GET currencies` */
  currencies(): Observable<Currency[]> {
    return this.api.get<Currency[] | RawPaginated<Currency>>('currencies').pipe(map(toArray));
  }

  /* ---------- auth required ---------- */

  /** `GET category/categories/tree` (auth) */
  categoriesTree(): Observable<Category[]> {
    return this.api.get<Category[] | RawPaginated<Category>>('category/categories/tree').pipe(map(toArray));
  }

  /** `GET brands` (auth) */
  brands(params: QueryParams = {}): Observable<Paginated<Brand>> {
    return this.api.list<Brand>('brands', { params: { per_page: 100, ...params } });
  }

  /** `GET vendors?search=` (auth): vendors approved on this tenant. */
  vendors(search?: string, params: QueryParams = {}): Observable<Paginated<Vendor>> {
    return this.api.list<Vendor>('vendors', { params: { search, per_page: 50, ...params } });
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

  /** `GET faq-categories` (auth) */
  faqCategories(): Observable<FaqCategory[]> {
    return this.api.get<FaqCategory[] | RawPaginated<FaqCategory>>('faq-categories').pipe(map(toArray));
  }

  /** `GET faqs?category_id=` (auth) */
  faqs(categoryId?: number): Observable<Faq[]> {
    return this.api
      .get<Faq[] | RawPaginated<Faq>>('faqs', { params: { category_id: categoryId } })
      .pipe(map(toArray));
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
