import { DOCUMENT } from '@angular/common';
import { Injectable, effect, inject, Injector, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { map } from 'rxjs';

import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';

/** Route `title` values are translation keys; the tenant name is appended. */
@Injectable({ providedIn: 'root' })
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly routeTitle = signal({ seo: '', key: '' });
  private started = false;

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
    const initialUrl = this.document.documentElement.dataset['storefrontUrl'];
    const tags = this.document.querySelectorAll('[data-storefront-seo]');
    const seo =
      tags.length && initialUrl === snapshot.url
        ? this.document
            .querySelector('meta[data-storefront-seo][property="og:title"]')
            ?.getAttribute('content') || ''
        : '';
    if (!seo) {
      tags.forEach((node) => node.remove());
    }
    this.routeTitle.set({ seo, key: this.buildTitle(snapshot) ?? this.dataTitle(snapshot) });
    if (this.started) {
      return;
    }
    this.started = true;
    const translator = this.injector.get(TranslateService);
    const settings = this.injector.get(StorefrontSettingsStore);
    const translationRefresh = toSignal(translator.onTranslationRefresh.pipe(map(() => ({}))), {
      injector: this.injector,
    });
    effect(
      () => {
        translationRefresh();
        const { seo, key } = this.routeTitle();
        const siteName = settings.siteName();
        const page = seo || (key && translator.instant(key));
        this.title.setTitle(
          seo && !siteName
            ? seo
            : !siteName
              ? page || ''
              : page && page !== siteName && !page.endsWith(` · ${siteName}`)
                ? `${page} · ${siteName}`
                : siteName,
        );
      },
      { injector: this.injector },
    );
  }
}
