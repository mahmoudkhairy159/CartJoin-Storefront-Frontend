import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { TitleStrategy } from '@angular/router';
import { TranslatedTitleStrategy } from '@core/i18n/translated-title.strategy';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { storefrontPreviewNonce } from '@core/state/storefront-preview-url';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import {
  SeoPage, presentStorefrontSeo, replaceStorefrontHead, storefrontDirectoryPresentation, storefrontDirectoryRoute,
} from './storefront-seo.mjs';

@Injectable({ providedIn: 'root' })
export class StorefrontMetadataService {
  private readonly document = inject(DOCUMENT);
  private readonly title = inject(TitleStrategy);
  private readonly preferences = inject(PreferencesStore);
  private readonly settings = inject(StorefrontSettingsStore);

  apply(input: Omit<SeoPage, 'url' | 'locale'>): void {
    const url = new URL(this.document.location.href);
    const locale = input.seo?.content_locale ?? input.content?.content_locale ?? this.preferences.language();
    const { title, tags } = presentStorefrontSeo({
      ...input,
      url,
      locale,
      design: input.design ?? this.settings.design(),
      preview: input.preview || Boolean(storefrontPreviewNonce(url)),
    });
    if (this.title instanceof TranslatedTitleStrategy) this.title.setResolvedTitle(title);
    if (input.kind === 'product' &&
        this.document.documentElement.dataset['storefrontGuestProductMiss'] === url.pathname) {
      this.keepOutOfSearch();
      return;
    }
    this.replace(tags);
  }

  protectPreview(): void {
    this.replace([
      { tag: 'meta', attributes: { name: 'robots', content: 'noindex,nofollow' } },
      { tag: 'meta', attributes: { name: 'referrer', content: 'no-referrer' } },
    ]);
  }

  applyDirectory(content: NonNullable<SeoPage['content']>, noindex = false): void {
    const route = storefrontDirectoryRoute(this.document.location.pathname);
    if (!route?.segment) return;
    this.apply(storefrontDirectoryPresentation(route, this.preferences.language(), content, {
      canonical_origin: this.settings.settings()?.canonical_origin,
      noindex,
    }));
  }

  keepOutOfSearch(): void {
    this.replace([{ tag: 'meta', attributes: { name: 'robots', content: 'noindex,follow' } }]);
  }

  hideProduct(): void {
    if (this.title instanceof TranslatedTitleStrategy) this.title.setResolvedTitle('');
    this.keepOutOfSearch();
  }

  clear(): void {
    this.document.head.querySelectorAll('[data-storefront-seo]').forEach((node) => node.remove());
  }

  private replace(tags: ReturnType<typeof presentStorefrontSeo>['tags']): void {
    replaceStorefrontHead(this.document, tags);
  }
}
