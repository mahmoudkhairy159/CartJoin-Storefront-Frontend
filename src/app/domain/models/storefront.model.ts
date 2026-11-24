import type { ImageSource } from '@cartjoin/dashboard-core/image';
import type { SeoMetadata } from '@core/seo/storefront-seo.mjs';
import { Product } from './catalog.model';

/** `GET storefront/settings` */
export type AnnouncementPage =
  'home' | 'shop' | 'product' | 'flash' | 'content' | 'cart' | 'checkout';

export interface AnnouncementBar {
  enabled: boolean;
  text: string | null;
  fallback_text?: string | null;
  url?: string | null;
  pages?: AnnouncementPage[] | null;
  expires_at?: string | null;
}

export interface StorefrontSettings {
  default_locale?: 'en' | 'ar' | null;
  canonical_origin?: string | null;
  guest_checkout_enabled?: boolean;
  buyer_capabilities?: { flash_sales: boolean; catalog_quick_filters?: boolean };
  announcement_bar?: AnnouncementBar | null;
  branding?: StorefrontBranding | null;
  social_links?: Record<string, string> | null;
  footer_copyright_text?: string | null;
  cookie_consent_enabled?: boolean;
  design?: StorefrontDesign | null;
  preview_tenant_key?: string;
}

export interface StorefrontDesign {
  footer?: { footer_copyright_text?: string | null; social_links?: Record<string, string> | null };
  announcement_text?: Partial<Record<'en' | 'ar', string | null>> | null;
  home_config?: { sections?: readonly unknown[] } | null;
  site_name?: string | null;
  logo_url?: string | null;
  hero?: Partial<Record<'en' | 'ar', StorefrontHero | null>> | null;
  colors?: Partial<Record<'noir' | 'ivory', StorefrontColors | null>> | null;
  /** Tenant's default theme for shoppers who never chose one (else the OS scheme). */
  default_theme?: 'noir' | 'ivory' | null;
  templates?: Partial<Record<StorefrontTemplateKey, StorefrontTemplateCopy | null>> | null;
  sections?: Partial<Record<StorefrontSectionKey, boolean | null>> | null;
  chrome?: { favicon_url?: string | null; share_image_url?: string | null } | null;
}

export function publishedHomeLayoutSignature(design?: StorefrontDesign | null): string {
  return JSON.stringify(design?.home_config?.sections ?? []);
}

export type StorefrontTemplateKey =
  | 'shop'
  | 'product'
  | 'vendors'
  | 'vendor'
  | 'brands'
  | 'flash'
  | 'branches'
  | 'faqs'
  | 'journal'
  | 'page'
  | 'cart'
  | 'checkout'
  | 'account'
  | 'orders'
  | 'invoice'
  | 'returns'
  | 'wishlist'
  | 'reviews'
  | 'wallet'
  | 'loyalty'
  | 'gift_cards'
  | 'payments'
  | 'profile'
  | 'notifications'
  | 'support'
  | 'tracking'
  | 'sign_in'
  | 'forgot'
  | 'verify'
  | 'reset_password'
  | 'maintenance'
  | 'not_found'
  | 'home_quote'
  | 'home_story'
  | 'home_chapters'
  | 'home_ribbon'
  | 'home_brand_wall';

export type StorefrontTemplateCopy = Partial<
  Record<'en' | 'ar', { heading?: string | null; description?: string | null } | null>
>;

export type StorefrontSectionKey =
  | 'hero'
  | 'makers'
  | 'departments'
  | 'newest'
  | 'promotions'
  | 'featured'
  | 'chapters'
  | 'ribbon'
  | 'brand_wall'
  | 'quote'
  | 'story'
  | 'trust';

export interface PublishedStorefrontDesign {
  design?: StorefrontDesign | null;
  preview_tenant_key?: string;
}

export interface StorefrontHero {
  heading?: string | null;
  description?: string | null;
  primary_label?: string | null;
  secondary_label?: string | null;
}

export interface StorefrontColors {
  background?: string | null;
  text?: string | null;
  accent?: string | null;
  accent_text?: string | null;
}

export interface StorefrontBranding {
  logo_url?: string | null;
  favicon_url?: string | null;
  /** Not in the backend resource yet — optional tenant accent override. */
  accent_color?: string | null;
}

export type BannerPlacement =
  | 'homepage_hero'
  | 'homepage_promo'
  | 'category_top'
  | 'product_page_side'
  | 'popup'
  | 'sidebar_sticky';

export interface Banner {
  id: number;
  title?: string | null;
  subtitle?: string | null;
  description?: string | null;
  image_url?: string | null;
  image_variants?: ImageSource[];
  mobile_image_url?: string | null;
  mobile_image_variants?: ImageSource[];
  alt_text?: string | null;
  link_url?: string | null;
  link_target?: string | null;
  /** Compatibility with the older composed storefront response. */
  url?: string | null;
  placement: BannerPlacement;
  starts_at?: string | null;
  ends_at?: string | null;
  translations?: Record<string, Pick<Banner, 'title' | 'subtitle' | 'description'>>;
}

export interface ContentBlock {
  id?: number;
  key: string;
  type?: number;
  format?: 'html' | 'text' | 'markdown' | 'image_cta' | 'product_list';
  content_locale?: 'en' | 'ar' | null;
  title?: string | null;
  body?: string | null;
  content?: string | null;
  rendered_html?: string | null;
  image_url?: string | null;
  image_alt?: string | null;
  link_url?: string | null;
  cta_label?: string | null;
  products?: Array<{ id: number; slug: string; title: string; image_url?: string | null; href: string }>;
}

export interface BannerSchedule {
  server_time: string;
  next_start_at: string | null;
}

/** `GET storefront/home` */
export type StorefrontHomeSection =
  | { type: 'banner_placement'; placement: 'homepage_hero' | 'homepage_promo'; banners?: Banner[] }
  | { type: 'featured_category' | 'featured_products'; category_id?: number; label?: string | null; products: Product[] };

export interface StorefrontHomePreview {
  uses_custom_layout: boolean;
  sections: StorefrontHomeSection[];
}

export interface StorefrontHome {
  seo?: SeoMetadata;
  settings?: Pick<StorefrontSettings, 'design'>;
  sponsored_products?: readonly { id: number; name: string; slug: string }[];
  banners?: Partial<Record<'homepage_hero' | 'homepage_promo', Banner[]>>;
  uses_custom_layout?: boolean;
  sections?: StorefrontHomeSection[];
  banner_schedule?: BannerSchedule;
  /** Legacy flat home response. */
  homepage_hero?: Banner[];
  homepage_promo?: Banner[];
  featured_products?: Product[];
  featured_category?: { id: number; name: string; slug: string; products?: Product[] } | null;
}

/** Product data with the merchandising carried by `GET storefront/products/{slug}`. */
export interface StorefrontProduct extends Product {
  banners?: { product_page_side?: Banner[] };
  banner_schedule?: BannerSchedule;
}

/** `GET cms/pages/{slug}` */
export interface CmsPage {
  id: number;
  slug: string;
  title: string;
  content?: string | null;
  rendered_html?: string | null;
  content_locale?: 'en' | 'ar' | null;
  canonical_path?: string;
  localized_paths?: Partial<Record<'en' | 'ar', string>>;
  revision?: number | null;
  blocks?: ContentBlock[];
  media?: CmsPageMedia[];
  meta_title?: string | null;
  meta_description?: string | null;
  seo?: SeoMetadata;
  updated_at?: string;
}

export interface CmsPageMedia {
  id: number;
  url: string;
  mime_type?: string | null;
  alt_text?: string | null;
  width?: number | null;
  height?: number | null;
  variants?: Array<{ width: number; height?: number; url: string }>;
}

export type NavigationLocation = 'header' | 'footer' | 'mobile';

export interface CmsPolicyLinks {
  terms: string | null;
  privacy: string | null;
}

export interface NavigationMenuItem {
  id: number;
  label: string;
  label_locale?: 'en' | 'ar' | null;
  href?: string | null;
  url?: string | null;
  target?: '_self' | '_blank';
  children?: NavigationMenuItem[];
}

/** `GET cms/navigation-menus/{location}` */
export interface NavigationMenu {
  location: NavigationLocation;
  items: NavigationMenuItem[];
  tree?: NavigationMenuItem[];
}

/** `GET tenant-branches` */
export interface Branch {
  id: number;
  name: string;
  address?: {
    address: string | null;
    latitude: string | number | null;
    longitude: string | number | null;
  } | null;
  phone?: string | null;
  image_url?: string | null;
  is_pickup_point?: boolean | 0 | 1;
  working_hours?: { day: number; opens_at: string; closes_at: string }[];
}

/** `GET faq-categories`, `GET faqs` */
export interface FaqCategory {
  id: number;
  name: string;
  faqs_count?: number;
}

export interface Faq {
  id: number;
  question: string;
  answer: string;
  category_id?: number;
  faq_category_id?: number | null;
  helpful_count?: number;
  not_helpful_count?: number;
  viewer_vote?: 0 | 1 | null;
}

export interface FaqHelpfulness {
  helpful_count: number;
  not_helpful_count: number;
  viewer_vote: 0 | 1 | null;
}
