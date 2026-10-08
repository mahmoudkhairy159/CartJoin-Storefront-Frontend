import { Product } from './catalog.model';

/** `GET storefront/settings` */
export interface StorefrontSettings {
  announcement_bar?: { enabled: boolean; text: string; link_url?: string | null } | null;
  branding?: StorefrontBranding | null;
  social_links?: Record<string, string> | null;
  footer_copyright_text?: string | null;
  cookie_consent_enabled?: boolean;
}

export interface StorefrontBranding {
  logo_url?: string | null;
  favicon_url?: string | null;
  og_default_image_url?: string | null;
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
  image_url: string;
  mobile_image_url?: string | null;
  link_url?: string | null;
  link_target?: '_self' | '_blank' | null;
  placement: BannerPlacement;
  starts_at?: string | null;
  ends_at?: string | null;
}

export interface ContentBlock {
  key: string;
  title?: string | null;
  body?: string | null;
  image_url?: string | null;
}

/** `GET storefront/home` — sections keyed by type. */
export interface StorefrontHome {
  homepage_hero?: Banner[];
  homepage_promo?: Banner[];
  featured_products?: Product[];
  featured_category?: { id: number; name: string; slug: string; products?: Product[] } | null;
  content_blocks?: ContentBlock[];
}

/** `GET cms/pages/{slug}` */
export interface CmsPage {
  id: number;
  slug: string;
  title: string;
  body: string;
  meta_title?: string | null;
  meta_description?: string | null;
  updated_at?: string;
}

export interface NavigationMenuItem {
  label: string;
  url: string;
  target?: '_self' | '_blank';
  children?: NavigationMenuItem[];
}

/** `GET cms/navigation-menus/{location}` */
export interface NavigationMenu {
  location: 'header' | 'footer';
  items: NavigationMenuItem[];
}

/** `GET tenant-branches` */
export interface Branch {
  id: number;
  name: string;
  address?: string | null;
  phone?: string | null;
  opening_hours?: string | null;
  image_url?: string | null;
  is_pickup_point?: boolean;
  latitude?: string | null;
  longitude?: string | null;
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
}

/** `GET configs/terms` */
export interface TermsConfig {
  privacy?: string | null;
  terms?: string | null;
  cancellation_policy?: string | null;
}
