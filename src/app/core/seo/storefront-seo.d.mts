import type { StorefrontDesign } from '@domain/models/storefront.model';

export interface SeoMetadata {
  title?: string | null;
  description?: string | null;
  canonical_url?: string | null;
  canonical_origin?: string | null;
  localized_paths?: Partial<Record<SeoLanguage, string>>;
  content_locale?: SeoLanguage | null;
  og_image?: string | null;
  noindex?: boolean;
  json_ld?: unknown;
}

type SeoLanguage = 'en' | 'ar';
export type SeoPageKind = 'home' | 'shop' | 'product' | 'page' | 'brands' | 'branches' |
  'journal' | 'faqs' | 'vendor' | 'vendors' | 'flash';

interface SeoContent {
  meta_title?: string | null;
  title?: string | null;
  name?: string | null;
  meta_description?: string | null;
  short_description?: string | null;
  description?: string | null;
  rendered_html?: string | null;
  content?: string | null;
  canonical_path?: string;
  localized_paths?: Partial<Record<SeoLanguage, string>>;
  content_locale?: SeoLanguage | null;
  image_url?: string | null;
}

export interface SeoPage {
  kind: SeoPageKind;
  locale: SeoLanguage;
  url: URL;
  seo?: SeoMetadata;
  content?: SeoContent;
  design?: StorefrontDesign | null;
  preview?: boolean;
  fallbackTitle?: string;
}

export interface StorefrontDirectoryRoute {
  section: string;
  kind: SeoPageKind;
  segment?: string;
  titles: Record<SeoLanguage, string>;
}

export const shopQueryKeys: readonly string[];
export const SHOP_PAGE_SIZE: number;
export function storefrontRouteKey(url: URL): string;
export function storefrontSeoRouteKey(url: URL): string;
export function redirectLocation(value: unknown, source: URL): string | null;
export function privateStorefrontPath(path: string): boolean;
export function storefrontDirectoryRoute(path: string): StorefrontDirectoryRoute | null;
export function storefrontDirectoryPresentation(
  route: StorefrontDirectoryRoute, locale: SeoLanguage, content?: SeoContent, seo?: SeoMetadata,
): Omit<SeoPage, 'locale' | 'url'>;
export function replaceStorefrontHead(document: Document, tags: ReturnType<typeof presentStorefrontSeo>['tags']): void;
export function presentStorefrontSeo(input: SeoPage): {
  title: string;
  description: string;
  tags: Array<{ tag: 'meta' | 'link' | 'script'; attributes: Record<string, string>; content?: string }>;
};
