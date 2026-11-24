import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { TitleStrategy } from '@angular/router';
import { TranslatedTitleStrategy } from '@core/i18n/translated-title.strategy';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { storefrontPreviewNonce } from '@core/state/storefront-preview-url';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { SeoPage, presentStorefrontSeo } from './storefront-seo.mjs';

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

  keepOutOfSearch(): void {
    this.replace([{ tag: 'meta', attributes: { name: 'robots', content: 'noindex,follow' } }]);
  }

  clear(): void {
    this.document.head.querySelectorAll('[data-storefront-seo]').forEach((node) => node.remove());
  }

  private replace(tags: ReturnType<typeof presentStorefrontSeo>['tags']): void {
    this.clear();
    for (const { tag, attributes, content } of tags) {
      const element = this.document.createElement(tag);
      element.dataset['storefrontSeo'] = '';
      for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
      if (content) element.textContent = content;
      this.document.head.append(element);
    }
  }
}
