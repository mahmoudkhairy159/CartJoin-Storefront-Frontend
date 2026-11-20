import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

import { StorefrontColors, StorefrontDesign } from '@domain/models/storefront.model';
import { contrastRatio } from './contrast';
import { PreferencesStore } from './preferences.store';

export type Theme = 'noir' | 'ivory';

/** Default inputs per theme (DESIGN.md roles), used for contrast checks. */
const DEFAULTS: Record<Theme, Required<Record<keyof StorefrontColors, string>>> = {
  ivory: { background: '#f2efec', text: '#191715', accent: '#755825', accent_text: '#fdfcfb' },
  noir: { background: '#090808', text: '#f9f7f4', accent: '#d8b984', accent_text: '#090808' },
};

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Noir (dark) / Ivory (light) via `html[data-theme]`.
 *
 * Which theme shows: the shopper's own choice (header toggle, persisted and
 * synced to the account by the profile feature) → the tenant's
 * `design.default_theme` → the OS `prefers-color-scheme`.
 *
 * Tenant colours: only four inputs are accepted (`--paper`, `--ink`,
 * `--accent`, `--accent-ink`); `_tokens.scss` derives every other step from
 * them. Accent pairs are contrast-guarded: text on the accent falls back to
 * ink/paper below 4.5:1, accent-as-text falls back to ink below 4.5:1, and the
 * focus ring falls back to ink below 3:1.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly preferences = inject(PreferencesStore);
  private readonly themeSignal = signal<Theme>(this.preferences.theme() ?? this.systemTheme());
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

  /** Tenant default theme; ignored once the shopper has chosen one. */
  applyDefault(theme: Theme | null | undefined): void {
    if (this.preferences.theme()) {
      return;
    }
    const next = theme === 'noir' || theme === 'ivory' ? theme : this.systemTheme();
    if (next !== this.themeSignal()) {
      this.set(next, false);
    }
  }

  applyColors(colors: StorefrontDesign['colors'], legacyAccent?: string | null): void {
    this.colors = colors;
    this.legacyAccent = legacyAccent ?? null;
    this.apply(this.themeSignal());
  }

  private systemTheme(): Theme {
    const view = this.document.defaultView;
    return view?.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'noir' : 'ivory';
  }

  private apply(theme: Theme): void {
    const root = this.document.documentElement;
    root.setAttribute('data-theme', theme);

    const tenant = this.colors?.[theme] ?? {};
    const pick = (name: keyof StorefrontColors): string | null => {
      const value = tenant[name] ?? (name === 'accent' ? this.legacyAccent : null);
      return value && HEX.test(value) ? value : null;
    };
    const set = (prop: string, value: string | null): void => {
      if (value) {
        root.style.setProperty(prop, value);
      } else {
        root.style.removeProperty(prop);
      }
    };

    const paper = pick('background');
    const ink = pick('text');
    const accent = pick('accent');
    let accentInk = pick('accent_text');
    set('--paper', paper);
    set('--ink', ink);
    set('--accent', accent);

    const defaults = DEFAULTS[theme];
    const effPaper = paper ?? defaults.background;
    const effInk = ink ?? defaults.text;
    const effAccent = accent ?? defaults.accent;

    if (accent || accentInk) {
      const candidate = accentInk ?? defaults.accent_text;
      if (contrastRatio(effAccent, candidate) < 4.5) {
        // Fall back to whichever of ink / paper reads on the accent.
        accentInk =
          contrastRatio(effAccent, effInk) >= contrastRatio(effAccent, effPaper)
            ? effInk
            : effPaper;
      }
    }
    set('--accent-ink', accentInk);

    const guarded = !!(accent || paper);
    set(
      '--accent-text',
      guarded && contrastRatio(effAccent, effPaper) < 4.5 ? 'var(--ink)' : null,
    );
    set('--focus', guarded && contrastRatio(effAccent, effPaper) < 3 ? 'var(--ink)' : null);

    this.document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', effPaper);
  }
}
