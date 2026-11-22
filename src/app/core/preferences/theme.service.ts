import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

import { StorefrontColors, StorefrontDesign } from '@domain/models/storefront.model';
import { contrastRatio, luminance } from './contrast';
import { PreferencesStore } from './preferences.store';

export type Theme = 'noir' | 'ivory';

/** Default inputs per theme (DESIGN.md roles), used for contrast checks. */
const DEFAULTS: Record<Theme, Required<Record<keyof StorefrontColors, string>>> = {
  ivory: { background: '#f2efec', text: '#191715', accent: '#755825', accent_text: '#fdfcfb' },
  noir: { background: '#090808', text: '#f9f7f4', accent: '#d8b984', accent_text: '#090808' },
};

const HEX = /^#[0-9a-f]{6}$/i;
const BLACK = '#000000';
const WHITE = '#ffffff';

function readableForeground(background: string, ...candidates: string[]): string {
  return (
    candidates.find((color) => contrastRatio(background, color) >= 4.5) ??
    (contrastRatio(background, BLACK) > contrastRatio(background, WHITE) ? BLACK : WHITE)
  );
}

/**
 * Noir (dark) / Ivory (light) via `html[data-theme]`.
 *
 * Which theme shows: the shopper's own choice (header toggle, persisted and
 * synced to the account by the profile feature) → the tenant's
 * `design.default_theme` → the OS `prefers-color-scheme`.
 *
 * Tenant colours: only four inputs are accepted (`--paper`, `--ink`,
 * `--accent`, `--accent-ink`); `_tokens.scss` derives every other step from
 * them. Guard the foreground pairs at runtime as published designs may predate
 * validation. Low-contrast accents remain available for non-text decoration.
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
    const defaults = DEFAULTS[theme];
    const effPaper = paper ?? defaults.background;
    const effInk = readableForeground(effPaper, ink ?? defaults.text);
    const effAccent = accent ?? defaults.accent;
    const accentInk = pick('accent_text');
    const effAccentInk = readableForeground(
      effAccent,
      accentInk ?? defaults.accent_text,
      effInk,
      effPaper,
    );
    const customCanvas = !!(paper || ink);
    const compactPalette =
      customCanvas &&
      (contrastRatio(effPaper, effInk) < 9 ||
        (theme === 'ivory' && contrastRatio(WHITE, effInk) < 7));
    // Keep neutral surface steps inside the accessible pair when a tenant uses
    // a dark canvas in Ivory or supplies a foreground near the minimum ratio.
    set('--paper', paper);
    set('--ink', ink || effInk !== defaults.text ? effInk : null);
    set('--accent', accent);
    set('--accent-ink', accent || accentInk ? effAccentInk : null);
    const hoverTone = luminance(effAccent) >= luminance(effAccentInk) ? WHITE : BLACK;
    set('--accent-hover-tone', accent || accentInk ? hoverTone : null);
    set('--palette-surface', compactPalette ? 'var(--paper)' : null);
    set('--palette-text', compactPalette ? 'var(--ink)' : null);

    const guarded = !!(accent || customCanvas);
    // The accent also appears on tinted badge and raised panel backgrounds.
    const accentOnCanvas = contrastRatio(effAccent, effPaper);
    set(
      '--accent-text',
      guarded &&
        (accentOnCanvas < 7 ||
          (theme === 'ivory' && !compactPalette && contrastRatio(effAccent, WHITE) < 4.5))
        ? 'var(--ink)'
        : null,
    );
    set('--focus', guarded ? 'var(--accent-text)' : null);

    this.document.querySelector('meta[name="theme-color"]')?.setAttribute('content', effPaper);
  }
}
