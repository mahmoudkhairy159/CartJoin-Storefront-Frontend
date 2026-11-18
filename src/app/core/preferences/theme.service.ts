import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

import { StorefrontColors, StorefrontDesign } from '@domain/models/storefront.model';
import { PreferencesStore } from './preferences.store';

export type Theme = 'noir' | 'ivory';

/**
 * Noir (default, dark) / Ivory (light) via `html[data-theme]`, persisted
 * locally and synced to the account with `me/update-preferences {dark_mode}`
 * by the profile feature. Published design supplies optional palette overrides.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly preferences = inject(PreferencesStore);
  private readonly themeSignal = signal<Theme>(this.preferences.theme());
  private colors: StorefrontDesign['colors'] = null;
  private legacyAccent: string | null = null;

  readonly theme = this.themeSignal.asReadonly();

  constructor() {
    this.apply(this.themeSignal());
  }

  set(theme: Theme, persist = true): void {
    this.themeSignal.set(theme);
    if (persist) {
      this.preferences.patch({ theme });
    }
    this.apply(theme);
  }

  toggle(): void {
    this.set(this.themeSignal() === 'noir' ? 'ivory' : 'noir');
  }

  applyColors(colors: StorefrontDesign['colors'], legacyAccent?: string | null): void {
    this.colors = colors;
    this.legacyAccent = legacyAccent ?? null;
    this.apply(this.themeSignal());
  }

  private apply(theme: Theme): void {
    const root = this.document.documentElement;
    if (theme === 'ivory') {
      root.setAttribute('data-theme', 'ivory');
    } else {
      root.removeAttribute('data-theme');
    }
    const colors = this.colors?.[theme];
    const tokens: Record<keyof StorefrontColors, string> = {
      background: '--paper',
      text: '--ink',
      accent: '--accent',
      accent_text: '--accent-ink',
    };
    for (const name of Object.keys(tokens) as (keyof StorefrontColors)[]) {
      const value = colors?.[name] ?? (name === 'accent' ? this.legacyAccent : null);
      if (value && /^#[0-9a-f]{6}$/i.test(value)) {
        root.style.setProperty(tokens[name], value);
      } else {
        root.style.removeProperty(tokens[name]);
      }
    }
    const background = root.style.getPropertyValue('--paper');
    this.document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', background || (theme === 'ivory' ? '#F3F0ED' : '#0B0B0C'));
  }
}
