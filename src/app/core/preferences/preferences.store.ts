import { Injectable, computed, signal } from '@angular/core';

const KEY = 'noor.storefront.prefs';

interface StoredPreferences {
  language?: 'en' | 'ar';
  theme?: 'noir' | 'ivory';
  currencyId?: number | null;
  sessionId?: string;
  cookieConsent?: 'essential' | 'all';
}

/**
 * Small localStorage-backed preference bag shared by i18n, theme, currency
 * and the guest session id (`X-Session-Id` for recently-viewed tracking).
 */
@Injectable({ providedIn: 'root' })
export class PreferencesStore {
  private readonly state = signal<StoredPreferences>(read());
  private readonly tenantLanguage = signal<'en' | 'ar'>('en');
  private readonly requestLanguage = signal<'en' | 'ar' | null>(null);
  private readonly previewLanguage = signal<'en' | 'ar' | null>(null);

  readonly hasLanguageChoice = computed(() => this.previewLanguage() !== null || this.state().language !== undefined);
  readonly language = computed(() =>
    this.previewLanguage() ?? this.requestLanguage() ?? this.state().language ?? this.tenantLanguage(),
  );
  /** The shopper's own theme choice, or null when they never picked one. */
  readonly theme = () => this.state().theme ?? null;
  readonly currencyId = computed(() => this.state().currencyId ?? null);
  readonly cookieConsent = () => this.state().cookieConsent ?? null;
  readonly sessionId = (): string => {
    const current = this.state().sessionId;
    if (current) {
      return current;
    }
    const generated = crypto.randomUUID();
    this.patch({ sessionId: generated });
    return generated;
  };

  patch(partial: StoredPreferences): void {
    const next = { ...this.state(), ...partial };
    this.state.set(next);
    if (partial.language) this.requestLanguage.set(null);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* storage may be unavailable (private mode); preferences stay in memory */
    }
  }

  applyTenantLanguage(language: 'en' | 'ar'): void {
    this.tenantLanguage.set(language);
  }

  applyRequestLanguage(language: 'en' | 'ar'): void {
    this.requestLanguage.set(language);
  }

  applyPreviewLanguage(language: 'en' | 'ar'): void {
    this.previewLanguage.set(language);
  }
}

function read(): StoredPreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as StoredPreferences;
    const locale = new URL(location.href).searchParams.get('lang');
    return locale === 'en' || locale === 'ar' ? { ...stored, language: locale } : stored;
  } catch {
    return {};
  }
}
