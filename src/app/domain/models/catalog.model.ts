import type { ImageSource } from '@cartjoin/dashboard-core/image';
import type { SeoMetadata } from '@core/seo/storefront-seo.mjs';

/**
 * Catalog resources as returned on the `user-api` surface. Money is always a
 * DECIMAL **string** — format with `MoneyPipe`, never parse to float.
 */
export interface Money {
  amount: string;
  currency?: string;
}

export interface ProductImage {
  id?: number;
  url: string;
  image_variants?: ImageSource[];
  alt_text?: string | null;
  is_primary?: boolean;
}

export interface AttributeValue {
  label: string;
  value: string;
  color_hex?: string | null;
}

export interface ProductVariant {
  id: number;
  sku: string;
  name?: string | null;
  price: string;
  compare_at_price?: string | null;
  image_url?: string | null;
  image_variants?: ImageSource[];
  stock_status?: 'in_stock' | 'low_stock' | 'out_of_stock' | string;
  quantity_available?: number | null;
  attribute_values?: AttributeValue[];
  flash_sale?: VariantFlashSale | null;
}

export interface Brand {
  id: number;
  name: string;
  slug?: string;
  description?: string | null;
  image_url?: string | null;
  website_url?: string | null;
  products_count?: number;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  parent_id?: number | null;
  sort_order?: number;
  image_url?: string | null;
  icon_url?: string | null;
  products_count?: number;
  children?: Category[];
  children_count?: number;
}

export interface RatingSummary {
  avg_rating: number;
  review_count: number;
  distribution?: Record<string, number>;
}

export interface Product {
  currency?: string;
  id: number;
  sku?: string;
  slug: string;
  name: string;
  description?: string | null;
  short_description?: string | null;
  meta_title?: string | null;
  meta_description?: string | null;
  image_url?: string | null;
  image_variants?: ImageSource[];
  is_featured?: boolean;
  price_range?: { min: string; max: string };
  published_at?: string | null;
  brand?: Pick<Brand, 'id' | 'name'> | null;
  vendor?: VendorSummary | null;
  categories?: Pick<Category, 'id' | 'name' | 'slug'>[];
  images?: ProductImage[];
  variants?: ProductVariant[];
  stock_status?: string;
  rating_summary?: RatingSummary;
  avg_rating?: number;
  review_count?: number;
  related_products?: Product[];
  seo?: SeoMetadata;
}

export interface VendorSummary {
  id: number;
  name: string;
  slug?: string;
  logo_url?: string | null;
}

/** `GET vendors/{id}` / `vendors/slug/{slug}` */
export interface Vendor extends VendorSummary {
  fulfillment?: {
    timezone?: string;
    hours?: { day: number; opens: string; closes: string }[] | null;
    delivery_areas?: { country: string; city?: string }[];
  };
  description?: string | null;
  website?: string | null;
  rating?: number;
  products_count?: number;
  approved_since?: string | null;
  addresses?: VendorAddress[];
}

export interface VendorAddress {
  id: number;
  type: 'legal' | 'warehouse' | 'office' | 'returns' | string;
  /** Enum slug echoed by the backend (preferred translation key). */
  type_key?: 'legal' | 'warehouse' | 'office' | 'returns' | string;
  type_label?: string | null;
  address_line_1: string;
  address_line_2?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
}

/** Recommendation rails: `{ rail_key, rail_label, products[] }` */
export interface RecommendationRail {
  rail_key: string;
  rail_label: string;
  products: RecommendedProduct[];
}

export interface RecommendedProduct {
  id: number;
  name: string;
  slug: string;
  price: string;
  image?: string | null;
  image_variants?: ImageSource[];
  score?: number;
}

/** `GET products/{variant}/price-quote` */
export interface PriceQuote {
  unit_price: string;
  quantity: number;
  subtotal: string;
  discount?: string;
  total: string;
  currency: string;
  coupon?: { code: string; eligible: boolean; reason_code?: string | null } | null;
}

/** Buyer-specific unit price for the requested variant and quantity. */
export interface BuyerDisplayQuote {
  variant_id: number;
  quantity: number;
  payable_unit_amount: string;
  payable_currency: string;
  display_unit_amount: string | null;
  display_currency: string | null;
  evaluated_at: string;
  flash_applied: boolean;
  flash_ends_at: string | null;
  quantity_breaks?: readonly {
    min_quantity: number;
    payable_unit_amount: string;
    display_unit_amount: string | null;
  }[];
}

/** `GET flash-sales/active` */
export interface FlashSale {
  id: number;
  name: string;
  slug: string;
  image_url?: string | null;
  description?: string | null;
  starts_at: string;
  ends_at: string;
  server_time?: string;
  phase?: 'active' | 'scheduled' | 'ended' | 'cancelled';
  currency?: string;
  products: FlashSaleItem[];
  products_pagination?: { current_page: number; last_page: number };
}

export type FlashSaleAvailability = 'available' | 'sold_out' | 'unavailable';

export interface FlashSaleItem {
  variant_id: number;
  product_id?: number;
  product_slug?: string;
  product_name?: string;
  image_url?: string | null;
  product?: Product;
  sale_price: string | null;
  regular_price?: string | null;
  currency?: string;
  stock_limit: number | null;
  remaining_stock: number | null;
  per_buyer_limit?: number | null;
  availability?: FlashSaleAvailability;
  available_to_sell?: boolean;
}

export interface VariantFlashSale {
  id: number;
  slug: string;
  name: string;
  starts_at: string;
  ends_at: string;
  server_time: string;
  regular_price: string;
  sale_price: string;
  stock_limit: number | null;
  remaining_stock: number | null;
  availability: FlashSaleAvailability;
  per_buyer_limit?: number | null;
}

/** `GET storefront/facets` */
export interface ProductFacets {
  attributes: { id: number; label: string; count: number }[];
  ratings: { score: number; count: number }[];
  min_price: string | null;
  max_price: string | null;
  currency?: string;
}

/** Id filters accept one id or several (OR within a filter, AND across filters). */
export type IdFilter = number | readonly number[];

export interface ProductListFilters {
  search?: string;
  /** Includes descendant categories server-side. */
  categoryId?: IdFilter;
  brandId?: IdFilter;
  attributeValueId?: IdFilter;
  minRating?: number;
  vendorId?: IdFilter;
  minPrice?: string;
  maxPrice?: string;
  inStock?: boolean;
  sort?: 'relevance' | 'price_asc' | 'price_desc' | 'newest' | 'popular';
  page?: number;
  per_page?: number;
}
