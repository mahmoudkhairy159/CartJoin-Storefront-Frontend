import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { catchError, forkJoin, of, switchMap } from 'rxjs';

import { StorefrontApi } from '@core/api/storefront.api';
import { ThemeService } from '@core/preferences/theme.service';
import {
  Banner,
  BannerPlacement,
  NavigationMenu,
  StorefrontDesign,
  StorefrontSectionKey,
  StorefrontSettings,
} from '@domain/models/storefront.model';

/**
 * Tenant-level storefront configuration, fetched once per page load:
 * `storefront/settings` (announcement bar, branding, socials, footer text,
 * cookie flag) plus the CMS `header` / `footer` navigation menus.
 */
@Injectable({ providedIn: 'root' })
export class StorefrontSettingsStore {
  private readonly api = inject(StorefrontApi);
  private readonly theme = inject(ThemeService);
  private readonly document = inject(DOCUMENT);
  private readonly settingsSignal = signal<StorefrontSettings | null>(null);
  private readonly headerMenuSignal = signal<NavigationMenu | null>(null);
  private readonly footerMenuSignal = signal<NavigationMenu | null>(null);
  private readonly menusLoaded = signal(false);
  private readonly settingsLoadedSignal = signal(false);
  private readonly draftDesign = signal<StorefrontDesign | null>(null);
  private readonly draftBanners = signal<Banner[] | null>(null);
  private started = false;

  readonly settings = this.settingsSignal.asReadonly();
  readonly design = computed(() => this.draftDesign() ?? this.settings()?.design);
  /** Tenant store name; empty until the tenant sets one (never the platform brand). */
  readonly siteName = computed(() => this.design()?.site_name || '');
  readonly designLogo = computed(() => this.design()?.logo_url || null);
  readonly logoUrl = computed(() => this.designLogo() ?? this.settings()?.branding?.logo_url);
  readonly previewTenantKey = computed(() => this.settings()?.preview_tenant_key);
  readonly headerMenu = this.headerMenuSignal.asReadonly();
  readonly footerMenu = this.footerMenuSignal.asReadonly();
  /** True once all three requests have settled (successfully or not). */
  readonly loaded = computed(() => this.settingsLoaded() && this.menusLoaded());
  readonly settingsLoaded = this.settingsLoadedSignal.asReadonly();
  /** The announcement bar when enabled and non-empty, else `null`. */
  readonly announcement = computed(() => {
    const bar = this.settingsSignal()?.announcement_bar;
    return bar?.enabled && bar.text ? bar : null;
  });

  constructor() {
    effect(() => {
      this.theme.applyDefault(this.design()?.default_theme);
      this.theme.applyColors(this.design()?.colors, this.settings()?.branding?.accent_color);
      this.applyFavicon(
        this.design()?.chrome?.favicon_url ?? this.settings()?.branding?.favicon_url,
      );
    });
    this.load();
  }

  sectionVisible(key: StorefrontSectionKey): boolean {
    return this.design()?.sections?.[key] !== false;
  }

  previewDesign(design: StorefrontDesign, banners?: Banner[]): void {
    this.draftDesign.set(design);
    this.draftBanners.set(banners ?? null);
  }

  previewBanners(placement: BannerPlacement, language: string): Banner[] | undefined {
    return this.draftBanners()
      ?.filter((banner) => banner.placement === placement)
      .map((banner) => {
        const translation = banner.translations?.[language];
        return translation
          ? { ...banner, ...translation, alt_text: translation.title ?? banner.alt_text }
          : banner;
      });
  }

  /** Idempotent — the first caller triggers the fetch, later calls are no-ops. */
  load(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.api
      .settings()
      .pipe(
        catchError(() => of(undefined)),
        switchMap((settings) =>
          settings
            ? of(settings)
            : this.api.publishedDesign().pipe(catchError(() => of(undefined))),
        ),
      )
      .subscribe((settings) => {
        this.settingsSignal.set(settings ?? null);
        this.settingsLoadedSignal.set(true);
      });
    forkJoin({
      header: this.api.navigation('header').pipe(catchError(() => of(undefined))),
      footer: this.api.navigation('footer').pipe(catchError(() => of(undefined))),
    }).subscribe(({ header, footer }) => {
      this.headerMenuSignal.set(header ?? null);
      this.footerMenuSignal.set(footer ?? null);
      this.menusLoaded.set(true);
    });
  }

  /** Current value of a navigation menu (`header` by default). */
  navigation(location: 'header' | 'footer' = 'header'): NavigationMenu | null {
    return location === 'header' ? this.headerMenuSignal() : this.footerMenuSignal();
  }

  private applyFavicon(url: string | null | undefined): void {
    const link = this.document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (link) {
      // No tenant favicon → an empty icon (never the CartJoin platform mark).
      link.href = url || 'data:,';
      link.removeAttribute('type');
    }
  }
}
