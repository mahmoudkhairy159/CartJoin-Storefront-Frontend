import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { TitleStrategy } from '@angular/router';

import { TranslatedTitleStrategy } from '@core/i18n/translated-title.strategy';
import { CmsPage } from '@domain/models/storefront.model';

import { cmsHttpUrl, cmsPagePath, storefrontPath } from './cms-paths';

@Injectable({ providedIn: 'root' })
export class CmsMetadataService {
  private readonly document = inject(DOCUMENT);
  private readonly titleStrategy = inject(TitleStrategy);

  apply(page: CmsPage, preview: boolean): void {
    const title = page.seo?.title || page.meta_title || page.title;
    if (this.titleStrategy instanceof TranslatedTitleStrategy) {
      this.titleStrategy.setResolvedTitle(title);
    }

    if (preview) {
      this.protectPreview();
      return;
    }

    this.clear();
    const origin = this.document.location.origin;
    const canonical = storefrontPath(page.seo?.canonical_url, origin) ??
      cmsPagePath(page.canonical_path, origin);
    if (canonical) {
      this.link('canonical', canonical.href);
      this.meta('property', 'og:url', canonical.href);
    }
    for (const locale of ['en', 'ar'] as const) {
      const alternate = cmsPagePath(page.localized_paths?.[locale], origin);
      if (alternate) {
        this.link('alternate', alternate.href, locale);
      }
    }
    const description = page.seo?.description || page.meta_description;
    if (description) {
      this.meta('name', 'description', description);
      this.meta('property', 'og:description', description);
    }
    this.meta('property', 'og:title', title);
    this.meta('property', 'og:type', 'website');
    const image = cmsHttpUrl(page.seo?.og_image, origin);
    if (image) {
      this.meta('property', 'og:image', image.href);
    }
    if (page.seo?.noindex) {
      this.meta('name', 'robots', 'noindex,follow');
    }
  }

  protectPreview(): void {
    this.clear();
    this.meta('name', 'robots', 'noindex,nofollow');
    this.meta('name', 'referrer', 'no-referrer');
  }

  clear(): void {
    this.document.head.querySelectorAll('[data-storefront-seo]').forEach((node) => node.remove());
  }

  private append(node: HTMLElement): void {
    node.dataset['storefrontSeo'] = '';
    this.document.head.appendChild(node);
  }

  private meta(attribute: 'name' | 'property', key: string, value: string): void {
    const node = this.document.createElement('meta');
    node.setAttribute(attribute, key);
    node.content = value;
    this.append(node);
  }

  private link(relation: string, href: string, locale?: string): void {
    const node = this.document.createElement('link');
    node.rel = relation;
    node.href = href;
    if (locale) {
      node.hreflang = locale;
    }
    this.append(node);
  }
}
