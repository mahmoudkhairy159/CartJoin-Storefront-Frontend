import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { PreferencesStore } from '@core/preferences/preferences.store';

export type AppLanguage = 'en' | 'ar';
export type AppDirection = 'ltr' | 'rtl';

export const APP_LANGUAGES: readonly AppLanguage[] = ['en', 'ar'] as const;

/**
 * Language + direction. Arabic flips `<html dir>` to `rtl`; every layout uses
 * logical properties so no per-direction overrides exist. Switching reloads the
 * document so server-translated content (product names, enum labels) agrees
 * with the UI catalogue — the JWT lives in localStorage so nothing is lost.
 */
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
    this.apply(this.languageSignal());
  }

  use(language: AppLanguage): void {
    if (language === this.languageSignal()) {
      return;
    }
    this.preferences.patch({ language });
    this.document.location.reload();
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
