import { DOCUMENT } from '@angular/common';
import { storefrontPreviewLocale } from '@core/state/storefront-preview-url';
import { DestroyRef, Injectable, afterNextRender, computed, inject, signal } from '@angular/core';
import { TranslateLoader, TranslateService } from '@ngx-translate/core';
import { Subscription, take } from 'rxjs';

import { HttpActivityTracker } from '@core/interceptors/http-activity';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';

export type AppLanguage = 'en' | 'ar';
export type AppDirection = 'ltr' | 'rtl';

export const APP_LANGUAGES: readonly AppLanguage[] = ['en', 'ar'] as const;

/** Longest the page stays dimmed waiting for the post-switch refetch. */
export const LANGUAGE_SWITCH_CAP_MS = 2500;

/** `<html data-lang-switching>` marks the in-between state for global CSS. */
const SWITCHING_ATTR = 'data-lang-switching';

/**
 * Owns the storefront language. A switch is staged so the page never
 * mirrors to RTL while English copy is still on screen:
 *
 * 1. enter `switching` (main content dims, `aria-busy`, language control busy);
 * 2. await the new ngx-translate catalogue;
 * 3. in one synchronous step flip the language signal, `<html lang dir>`,
 *    the stored preference and `?lang=` — the stored preference is what the
 *    locale interceptor and page effects read, so this is also the moment the
 *    backend content is refetched in the new language;
 * 4. stay dimmed until the API requests started after the flip settle (or
 *    `LANGUAGE_SWITCH_CAP_MS`), then leave `switching`.
 *
 * A catalogue that fails to load keeps the old language and shows the
 * generic error toast. The other language's catalogue is preloaded at idle
 * after first paint so most switches are near-instant.
 */
@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly translate = inject(TranslateService);
  private readonly loader = inject(TranslateLoader);
  private readonly preferences = inject(PreferencesStore);
  private readonly activity = inject(HttpActivityTracker);
  private readonly toast = inject(ToastService);
  private readonly document = inject(DOCUMENT);
  private readonly languageSignal = signal<AppLanguage>(this.preferences.language());
  private readonly switchingSignal = signal(false);

  readonly language = this.languageSignal.asReadonly();
  readonly direction = computed<AppDirection>(() => (this.languageSignal() === 'ar' ? 'rtl' : 'ltr'));
  /** True from the moment a switch is requested until the new content has settled. */
  readonly switching = this.switchingSignal.asReadonly();
  /** The language a toggle would switch to. */
  readonly other = computed<AppLanguage>(() => (this.languageSignal() === 'en' ? 'ar' : 'en'));

  private pending: Subscription | null = null;
  private switchToken = 0;
  private capTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.translate.addLangs([...APP_LANGUAGES]);
    // A shared ?lang= URL takes precedence. A rendered default applies to this
    // page without replacing the shopper's stored language choice.
    const url = new URL(this.document.location.href);
    const previewLocale = storefrontPreviewLocale(url);
    const root = this.document.documentElement;
    const requested = previewLocale ?? url.searchParams.get('lang');
    const rendered = root.dataset['storefrontUrl']
      ? root.dataset['storefrontRequestLang'] ?? root.lang
      : this.document.getElementById('storefront-cms-page')?.dataset['language'];
    const stored = this.preferences.language();
    const explicit = requested === 'en' || requested === 'ar' ? requested : null;
    const inferred = rendered === 'en' || rendered === 'ar' ? rendered : null;
    const language: AppLanguage = explicit ?? inferred ?? stored;

    if (previewLocale) {
      this.preferences.applyPreviewLanguage(previewLocale);
    } else if (explicit && language !== stored) {
      this.preferences.patch({ language });
    } else if (!explicit && inferred) {
      this.preferences.applyRequestLanguage(inferred);
    }
    this.languageSignal.set(language);
    // First paint: nothing is on screen yet, so apply immediately.
    this.translate.use(language);
    this.applyDocument(language);

    try {
      afterNextRender(() => this.schedulePreload());
    } catch {
      /* constructed outside an injection context that renders (tests) */
    }
    inject(DestroyRef).onDestroy(() => this.cancel());
  }

  /**
   * Switch to `language`. Resolves once the switch has fully settled (or was
   * superseded / failed). `persist = false` changes the visible language only
   * (design preview) and leaves the stored preference and URL untouched.
   */
  use(language: AppLanguage, persist: boolean | 'tenant-default' = true): Promise<void> {
    if (language === this.languageSignal() && !this.switchingSignal()) {
      return Promise.resolve();
    }
    this.cancel();
    const token = ++this.switchToken;
    this.enterSwitching();

    return new Promise<void>((resolve) => {
      this.pending = this.translate
        .use(language)
        .pipe(take(1))
        .subscribe({
          next: () => {
            if (token !== this.switchToken) {
              resolve();
              return;
            }
            const mark = this.activity.mark();
            this.flip(language, persist);
            this.settle(mark, token).then(resolve);
          },
          error: () => {
            if (token === this.switchToken) {
              // ngx-translate rolls its own current language back on failure.
              this.toast.show('errors.generic', { translate: true, tone: 'danger' });
              this.exitSwitching();
            }
            resolve();
          },
        });
    });
  }

  toggle(): Promise<void> {
    return this.use(this.other());
  }

  useTenantDefault(language: AppLanguage): void {
    if (!this.preferences.hasLanguageChoice() && !this.switching()) {
      void this.use(language, 'tenant-default');
    }
  }

  /** The synchronous flip: signal, document, preference and URL together. */
  private flip(language: AppLanguage, persist: boolean | 'tenant-default'): void {
    this.languageSignal.set(language);
    this.applyDocument(language);
    if (persist === 'tenant-default') {
      this.preferences.applyTenantLanguage(language);
      return;
    }
    if (!persist) {
      this.preferences.applyPreviewLanguage(language);
      return;
    }
    this.preferences.patch({ language });
    const url = new URL(this.document.location.href);
    url.searchParams.set('lang', language);
    this.document.defaultView?.history.replaceState(this.document.defaultView.history.state, '', url);
  }

  /**
   * Wait one macrotask so the effects triggered by the flip can start their
   * requests, then until those requests settle or the cap elapses.
   */
  private settle(mark: number, token: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const done = () => {
        if (token === this.switchToken) {
          this.exitSwitching();
        }
        resolve();
      };
      this.capTimer = setTimeout(done, LANGUAGE_SWITCH_CAP_MS);
      setTimeout(() => {
        void this.activity.whenSettled(mark).then(done);
      });
    });
  }

  private enterSwitching(): void {
    this.switchingSignal.set(true);
    this.document.documentElement.setAttribute(SWITCHING_ATTR, '');
  }

  private exitSwitching(): void {
    if (this.capTimer) {
      clearTimeout(this.capTimer);
      this.capTimer = null;
    }
    this.switchingSignal.set(false);
    this.document.documentElement.removeAttribute(SWITCHING_ATTR);
  }

  private cancel(): void {
    this.pending?.unsubscribe();
    this.pending = null;
    if (this.capTimer) {
      clearTimeout(this.capTimer);
      this.capTimer = null;
    }
  }

  private applyDocument(language: AppLanguage): void {
    const root = this.document.documentElement;
    root.lang = language;
    root.dir = language === 'ar' ? 'rtl' : 'ltr';
  }

  /** Load the other catalogue into the store when the browser is idle. */
  private schedulePreload(): void {
    const view = this.document.defaultView;
    const run = () => this.preload(this.other());
    if (view && 'requestIdleCallback' in view) {
      view.requestIdleCallback(run, { timeout: 4000 });
    } else {
      setTimeout(run, 1500);
    }
  }

  private preload(language: AppLanguage): void {
    const loaded = this.translate.getTranslations(language);
    if (loaded && Object.keys(loaded).length) {
      return;
    }
    this.loader
      .getTranslation(language)
      .pipe(take(1))
      .subscribe({
        next: (catalogue) => {
          const current = this.translate.getTranslations(language);
          if (!current || !Object.keys(current).length) {
            this.translate.setTranslation(language, catalogue);
          }
        },
        error: () => undefined,
      });
  }
}
