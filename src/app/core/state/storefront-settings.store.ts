import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';
import { catchError, forkJoin, of } from 'rxjs';

import { StorefrontApi } from '@core/api/storefront.api';
import { ThemeService } from '@core/preferences/theme.service';
import { NavigationMenu, StorefrontSettings } from '@domain/models/storefront.model';

/**
 * Tenant-level storefront configuration, fetched once per page load:
 * `storefront/settings` (announcement bar, branding, socials, footer text,
 * cookie flag) plus the CMS `header` / `footer` navigation menus. Branding is
 * pushed into `ThemeService.applyBranding` as soon as it lands.
 */
@Injectable({ providedIn: 'root' })
export class StorefrontSettingsStore {
  private readonly api = inject(StorefrontApi);
  private readonly theme = inject(ThemeService);
  private readonly document = inject(DOCUMENT);
  private readonly settingsSignal = signal<StorefrontSettings | null>(null);
  private readonly headerMenuSignal = signal<NavigationMenu | null>(null);
  private readonly footerMenuSignal = signal<NavigationMenu | null>(null);
  private readonly loadedSignal = signal(false);
  private started = false;

  readonly settings = this.settingsSignal.asReadonly();
  readonly headerMenu = this.headerMenuSignal.asReadonly();
  readonly footerMenu = this.footerMenuSignal.asReadonly();
  /** True once all three requests have settled (successfully or not). */
  readonly loaded = this.loadedSignal.asReadonly();
  /** The announcement bar when enabled and non-empty, else `null`. */
  readonly announcement = computed(() => {
    const bar = this.settingsSignal()?.announcement_bar;
    return bar?.enabled && bar.text ? bar : null;
  });

  constructor() {
    this.load();
  }

  /** Idempotent — the first caller triggers the fetch, later calls are no-ops. */
  load(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    forkJoin({
      settings: this.api.settings().pipe(catchError(() => of(undefined))),
      header: this.api.navigation('header').pipe(catchError(() => of(undefined))),
      footer: this.api.navigation('footer').pipe(catchError(() => of(undefined))),
    }).subscribe(({ settings, header, footer }) => {
      this.settingsSignal.set(settings ?? null);
      this.headerMenuSignal.set(header ?? null);
      this.footerMenuSignal.set(footer ?? null);
      this.theme.applyBranding(settings?.branding);
      this.applyFavicon(settings?.branding?.favicon_url);
      this.loadedSignal.set(true);
    });
  }

  /** Current value of a navigation menu (`header` by default). */
  navigation(location: 'header' | 'footer' = 'header'): NavigationMenu | null {
    return location === 'header' ? this.headerMenuSignal() : this.footerMenuSignal();
  }

  private applyFavicon(url: string | null | undefined): void {
    if (!url) {
      return;
    }
    const link = this.document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (link) {
      link.href = url;
    }
  }
}
