import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

import { StorefrontBranding } from '@domain/models/storefront.model';
import { PreferencesStore } from './preferences.store';

export type Theme = 'noir' | 'ivory';

/**
 * Noir (default, dark) / Ivory (light) via `html[data-theme]`, persisted
 * locally and synced to the account with `me/update-preferences {dark_mode}`
 * by the profile feature. Tenant branding overrides `--accent` at runtime.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly preferences = inject(PreferencesStore);
  private readonly themeSignal = signal<Theme>(this.preferences.theme());

  readonly theme = this.themeSignal.asReadonly();

  constructor() {
    this.apply(this.themeSignal());
  }

  set(theme: Theme): void {
    this.themeSignal.set(theme);
    this.preferences.patch({ theme });
    this.apply(theme);
  }

  toggle(): void {
    this.set(this.themeSignal() === 'noir' ? 'ivory' : 'noir');
  }

  /** `storefront/settings.branding` → accent colour + document title. */
  applyBranding(branding: StorefrontBranding | null | undefined): void {
    const root = this.document.documentElement;
    if (branding?.accent_color) {
      root.style.setProperty('--accent', branding.accent_color);
    }
  }

  private apply(theme: Theme): void {
    const root = this.document.documentElement;
    if (theme === 'ivory') {
      root.setAttribute('data-theme', 'ivory');
    } else {
      root.removeAttribute('data-theme');
    }
    const meta = this.document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', theme === 'ivory' ? '#F3F0ED' : '#0B0B0C');
  }
}
