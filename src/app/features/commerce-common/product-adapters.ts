import { Product, RecommendedProduct } from '@domain/models/catalog.model';
import { CartItem, WishlistItem } from '@domain/models/commerce.model';

export function cartVariantLabel(item: CartItem): string {
  const values = item.variant.attribute_values?.map((value) => value.value).filter(Boolean) ?? [];
  return values.length ? values.join(' / ') : (item.variant.name ?? '');
}

/** Shape a wishlist line as a `Product` so `<app-product-card>` can render it. */
export function wishlistItemToProduct(item: WishlistItem): Product {
  return {
    id: item.product.id,
    name: item.product.name,
    slug: item.product.slug,
    image_url: item.image ?? item.variant.image_url ?? null,
    price_range: { min: item.price, max: item.price },
    vendor: item.product.vendor ?? null,
    variants: [item.variant],
    stock_status: item.is_available ? 'in_stock' : 'out_of_stock',
  };
}

/** Shape a recommendation entry as a `Product`. */
export function recommendedToProduct(entry: RecommendedProduct): Product {
  return {
    id: entry.id,
    name: entry.name,
    slug: entry.slug,
    image_url: entry.image ?? null,
    image_variants: entry.image_variants,
    price_range: { min: entry.price, max: entry.price },
  };
}
