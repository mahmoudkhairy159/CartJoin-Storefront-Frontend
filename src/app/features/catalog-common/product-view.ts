import { Signal, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { map } from 'rxjs';

import { photoUrl } from '@core/placeholders';
import { Product, ProductVariant, RecommendedProduct } from '@domain/models/catalog.model';

/** One segment of a Vero-style headline; `em` segments render in italic serif. */
export interface TitlePart {
  text: string;
  em?: boolean;
}

export interface TitleKey {
  key: string;
  em?: boolean;
}

/**
 * Builds translated `titleParts` for `<app-section-head>` from i18n keys and
 * keeps them live across language changes. Must be called in an injection
 * context (field initialiser or constructor).
 */
export function translatedTitle(keys: TitleKey[]): Signal<TitlePart[]> {
  const translate = inject(TranslateService);
  const ids = keys.map((k) => k.key);
  return toSignal(
    translate.stream(ids).pipe(
      map((dict: Record<string, string>) => keys.map((k) => ({ text: dict[k.key] ?? k.key, em: k.em }))),
    ),
    { initialValue: keys.map((k) => ({ text: '', em: k.em })) },
  );
}

/** Lowest-priced variant, falling back to the price range. */
export function productPrice(product: Product | null | undefined): string {
  if (!product) {
    return '0';
  }
  const variant = cheapestVariant(product);
  return variant?.price ?? product.price_range?.min ?? '0';
}

export function productCompare(product: Product | null | undefined): string | null {
  const variant = product ? cheapestVariant(product) : undefined;
  return variant?.compare_at_price ?? null;
}

export function cheapestVariant(product: Product): ProductVariant | undefined {
  const variants = product.variants ?? [];
  if (variants.length === 0) {
    return undefined;
  }
  return [...variants].sort((a, b) => Number(a.price) - Number(b.price))[0];
}

/** First purchasable variant: in stock if possible, otherwise the first one. */
export function defaultVariant(product: Pick<Product, 'variants'>): ProductVariant | undefined {
  const variants = product.variants ?? [];
  return variants.find((v) => isVariantAvailable(v)) ?? variants[0];
}

export function isVariantAvailable(variant: ProductVariant | undefined): boolean {
  if (!variant) {
    return false;
  }
  if (variant.stock_status === 'out_of_stock') {
    return false;
  }
  if (variant.quantity_available !== undefined && variant.quantity_available !== null) {
    return variant.quantity_available > 0;
  }
  return true;
}

/** Percentage saved versus a compare-at price (display only, never money arithmetic). */
export function savePercent(price: string, compare: string | null | undefined): number | null {
  if (!compare) {
    return null;
  }
  const p = Number(price);
  const c = Number(compare);
  if (!Number.isFinite(p) || !Number.isFinite(c) || c <= p || c === 0) {
    return null;
  }
  return Math.round((1 - p / c) * 100);
}

/** Primary image (or the first) with a deterministic placeholder fallback. */
export function productImage(product: Product | null | undefined, seed = 0): string {
  if (!product) {
    return photoUrl(null, 'products', seed);
  }
  const primary = product.images?.find((i) => i.is_primary) ?? product.images?.[0];
  return photoUrl(primary?.url ?? product.image_url, 'products', product.id ?? seed);
}

/** Second image for the hover crossfade, when the product has one. */
export function productHoverImage(product: Product | null | undefined): string | null {
  const images = product?.images ?? [];
  if (images.length < 2) {
    return null;
  }
  const primaryIndex = Math.max(0, images.findIndex((i) => i.is_primary));
  return images.find((_, index) => index !== primaryIndex)?.url ?? null;
}

/** @deprecated Gradient fallbacks were removed; kept only until remaining callers (home) drop it. Always `'none'`. */
export function productGradient(_product?: Product | RecommendedProduct | null, _seed = 0): string {
  return 'none';
}

export function recommendedImage(item: RecommendedProduct, seed = 0): string {
  return photoUrl(item.image, 'products', item.id ?? seed);
}

export function ratingOf(product: Product): number {
  return product.rating_summary?.avg_rating ?? product.avg_rating ?? 0;
}

export function reviewCountOf(product: Product): number {
  return product.rating_summary?.review_count ?? product.review_count ?? 0;
}

/** @deprecated Unicode stars are not icons; render `star` / `star-fill` app-icons instead. */
export function stars(rating: number): string {
  const full = Math.max(0, Math.min(5, Math.round(rating)));
  return '★'.repeat(full) + '☆'.repeat(5 - full);
}

export function initialOf(name: string | null | undefined): string {
  return (name ?? '').trim().charAt(0).toUpperCase();
}

/** @deprecated Decorative "01" numbering is retired; no catalogue page uses it any more. */
export function pad2(index: number): string {
  return String(index + 1).padStart(2, '0');
}

/** Collects unique vendors from a product list (guest fallback for `vendors`). */
export function vendorsFromProducts(products: Product[]): NonNullable<Product['vendor']>[] {
  const seen = new Map<number, NonNullable<Product['vendor']>>();
  for (const product of products) {
    if (product.vendor && !seen.has(product.vendor.id)) {
      seen.set(product.vendor.id, product.vendor);
    }
  }
  return [...seen.values()];
}
