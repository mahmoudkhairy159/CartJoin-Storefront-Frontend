import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { PreferencesStore } from '@core/preferences/preferences.store';

export type AppLanguage = 'en' | 'ar';
export type AppDirection = 'ltr' | 'rtl';

export const APP_LANGUAGES: readonly AppLanguage[] = ['en', 'ar'] as const;

/** Applies the selected language and direction immediately and preserves the current page. */
@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly translate = inject(TranslateService);
  private readonly preferences = inject(PreferencesStore);
  private readonly document = inject(DOCUMENT);
  private readonly languageSignal = signal<AppLanguage>(this.preferences.language());

  readonly language = this.languageSignal.asReadonly();
  readonly direction = computed<AppDirection>(() => (this.languageSignal() === 'ar' ? 'rtl' : 'ltr'));

  constructor() {
    this.translate.addLangs([...APP_LANGUAGES]);
    // A ?lang= query parameter is an explicit share/override signal: it wins
    // over the stored preference and is persisted, so the choice survives a
    // reload. Without it the stored preference decides (old behaviour).
    const requested = new URL(this.document.location.href).searchParams.get('lang') ??
      this.document.getElementById('storefront-cms-page')?.dataset['language'];
    const stored = this.preferences.language();
    const language: AppLanguage = APP_LANGUAGES.includes(requested as AppLanguage)
      ? (requested as AppLanguage)
      : stored;

    if (language !== stored) {
      this.preferences.patch({ language });
    }
    this.languageSignal.set(language);
    this.apply(language);
  }

  use(language: AppLanguage, persist = true): void {
    if (language === this.languageSignal()) {
      return;
    }
    this.languageSignal.set(language);
    this.apply(language);
    if (!persist) {
      return;
    }
    this.preferences.patch({ language });
    const url = new URL(this.document.location.href);
    url.searchParams.set('lang', language);
    this.document.defaultView?.history.replaceState(this.document.defaultView.history.state, '', url);
  }

  toggle(): void {
    this.use(this.languageSignal() === 'en' ? 'ar' : 'en');
  }

  private apply(language: AppLanguage): void {
    this.translate.use(language);
    const root = this.document.documentElement;
    root.lang = language;
    root.dir = language === 'ar' ? 'rtl' : 'ltr';
  }
}
