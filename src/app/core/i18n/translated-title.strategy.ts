import { DOCUMENT } from '@angular/common';
import { Injectable, effect, inject, Injector, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { map } from 'rxjs';

import {
  presentStorefrontSeo, privateStorefrontPath, replaceStorefrontHead,
  storefrontDirectoryPresentation, storefrontDirectoryRoute, storefrontSeoRouteKey,
} from '@core/seo/storefront-seo.mjs';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { storefrontPreviewNonce } from '@core/state/storefront-preview-url';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';

/** Route `title` values are translation keys; the tenant name is appended. */
@Injectable({ providedIn: 'root' })
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly routeTitle = signal({ seo: '', key: '' });
  private readonly directoryUrl = signal<URL | null>(null);
  private started = false;
  private activeUrl = '';

  /** Most routes carry their title key in `data.title`; the deepest one wins. */
  private dataTitle(snapshot: RouterStateSnapshot): string {
    let key = '';
    for (let route = snapshot.root.firstChild; route; route = route.firstChild) {
      const title: unknown = route.routeConfig?.data?.['title'];
      if (typeof title === 'string' && title) {
        key = title;
      }
    }
    return key;
  }

  setResolvedTitle(title: string): void {
    this.routeTitle.update((current) => ({ ...current, seo: title }));
  }

  /**
   * Start after the router is constructed. Loading settings or translations
   * during router construction would re-enter it through the HTTP interceptors.
   */
  override updateTitle(snapshot: RouterStateSnapshot): void {
    const origin = this.document.location.origin;
    const initialUrl = this.document.documentElement.dataset['storefrontUrl'];
    const url = new URL(snapshot.url, origin);
    const key = storefrontSeoRouteKey(url);
    if (key !== this.activeUrl) {
      const serverTags = !this.started && initialUrl && storefrontSeoRouteKey(new URL(initialUrl, origin)) === key;
      this.directoryUrl.set(!serverTags && storefrontDirectoryRoute(url.pathname) ? url : null);
      if (!serverTags) {
        this.document.head.querySelectorAll('[data-storefront-seo]').forEach((node) => node.remove());
        if (privateStorefrontPath(url.pathname) || storefrontPreviewNonce(url) ||
            this.dataTitle(snapshot) === 'notFound.title') {
          const robots = this.document.createElement('meta');
          robots.dataset['storefrontSeo'] = '';
          robots.name = 'robots';
          robots.content = 'noindex,nofollow';
          this.document.head.append(robots);
        }
      }
      this.activeUrl = key;
      this.routeTitle.set({
        seo: serverTags ? this.title.getTitle() : '',
        key: this.buildTitle(snapshot) ?? this.dataTitle(snapshot),
      });
    }
    if (this.started) {
      return;
    }
    this.started = true;
    const translator = this.injector.get(TranslateService);
    const settings = this.injector.get(StorefrontSettingsStore);
    const preferences = this.injector.get(PreferencesStore);
    const translationRefresh = toSignal(translator.onTranslationRefresh.pipe(map(() => ({}))), {
      injector: this.injector,
    });
    effect(
      () => {
        translationRefresh();
        const { seo, key } = this.routeTitle();
        const url = this.directoryUrl();
        const directory = url && storefrontDirectoryRoute(url.pathname);
        if (url && directory && !seo) {
          const locale = preferences.language();
          const input = storefrontDirectoryPresentation(directory, locale, undefined, {
            canonical_origin: settings.settings()?.canonical_origin,
            noindex: Boolean(directory.segment),
          });
          const result = presentStorefrontSeo({
            ...input, url, locale, design: settings.design(), preview: Boolean(storefrontPreviewNonce(url)),
          });
          replaceStorefrontHead(this.document, result.tags);
          this.title.setTitle(result.title);
          return;
        }
        const siteName = settings.siteName();
        const page = key && translator.instant(key);
        this.title.setTitle(
          seo || (!siteName
              ? page || ''
              : page && page !== siteName && !page.endsWith(` · ${siteName}`)
                ? `${page} · ${siteName}`
                : siteName),
        );
      },
      { injector: this.injector },
    );
  }
}
