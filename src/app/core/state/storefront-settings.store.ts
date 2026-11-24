import { DOCUMENT } from '@angular/common';
import { HttpContext } from '@angular/common/http';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, catchError, filter, finalize, forkJoin, fromEvent, merge, of, switchMap, timeout } from 'rxjs';

import { StorefrontApi } from '@core/api/storefront.api';
import { ReferenceApi } from '@core/api/reference.api';
import { AppLanguage, I18nService } from '@core/i18n/i18n.service';
import { ThemeService } from '@core/preferences/theme.service';
import { SILENT_BACKGROUND_REQUEST } from '@core/interceptors/api-request';
import {
  Banner,
  BannerPlacement,
  CmsPolicyLinks,
  NavigationMenu,
  NavigationMenuItem,
  StorefrontDesign,
  StorefrontHomePreview,
  StorefrontSectionKey,
  StorefrontSettings,
  publishedHomeLayoutSignature,
} from '@domain/models/storefront.model';

const SETTINGS_REFRESH_MS = 60_000;
const SETTINGS_RETRY_MS = 15_000;

@Injectable({ providedIn: 'root' })
export class StorefrontSettingsStore {
  private readonly api = inject(StorefrontApi);
  private readonly reference = inject(ReferenceApi);
  private readonly theme = inject(ThemeService);
  private readonly document = inject(DOCUMENT);
  private readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly settingsSignal = signal<StorefrontSettings | null>(null);
  private readonly buyerCapabilities = signal<StorefrontSettings['buyer_capabilities']>(undefined);
  private readonly headerMenuSignal = signal<NavigationMenu | null>(null);
  private readonly footerMenuSignal = signal<NavigationMenu | null>(null);
  private readonly mobileMenuSignal = signal<NavigationMenu | null>(null);
  private readonly cmsDraftMenu = signal<NavigationMenu | null>(null);
  private readonly policyLinks = signal<CmsPolicyLinks | null>(null);
  private readonly menusLoaded = signal(false);
  private readonly settingsLoadedSignal = signal(false);
  private readonly draftDesign = signal<StorefrontDesign | null>(null);
  private readonly draftBanners = signal<Banner[] | null>(null);
  private readonly draftHome = signal<StorefrontHomePreview | null>(null);
  private started = false;
  private fetchingSettings = false;
  private refreshSettingsAfter = 0;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private menuRequest?: Subscription;
  private menuLanguage: AppLanguage | null = null;
  private nextMenuRetry = 0;

  readonly settings = this.settingsSignal.asReadonly();
  readonly flashSalesAvailable = computed(() => this.buyerCapabilities()?.flash_sales ?? null);
  readonly catalogQuickFiltersAvailable = computed(
    () => this.buyerCapabilities()?.catalog_quick_filters === true,
  );
  readonly design = computed(() => this.draftDesign() ?? this.settings()?.design);
  readonly publishedHomeLayout = computed(() => {
    const settings = this.settings();
    return settings ? publishedHomeLayoutSignature(settings.design) : undefined;
  });
  readonly homePreview = this.draftHome.asReadonly();
  /** Tenant store name; empty until the tenant sets one (never the platform brand). */
  readonly siteName = computed(() => this.design()?.site_name || '');
  readonly designLogo = computed(() => this.design()?.logo_url || null);
  readonly logoUrl = computed(() => this.designLogo() ?? this.settings()?.branding?.logo_url);
  readonly previewTenantKey = computed(() => this.settings()?.preview_tenant_key);
  readonly cmsPreviewLocation = computed(() => this.cmsDraftMenu()?.location);
  readonly headerMenu = computed(() =>
    this.cmsPreviewLocation() === 'header' ? this.cmsDraftMenu() : this.headerMenuSignal(),
  );
  readonly footerMenu = computed(() =>
    this.cmsPreviewLocation() === 'footer' ? this.cmsDraftMenu() : this.footerMenuSignal(),
  );
  readonly mobileMenu = computed(() =>
    this.cmsPreviewLocation() === 'mobile' ? this.cmsDraftMenu() : this.mobileMenuSignal() ?? this.headerMenu(),
  );
  readonly policies = this.policyLinks.asReadonly();
  /** True once settings and the current locale's menus have settled. */
  readonly loaded = computed(() => this.settingsLoaded() && this.menusLoaded());
  readonly settingsLoaded = this.settingsLoadedSignal.asReadonly();
  /** The announcement bar when enabled and non-empty, else `null`. */
  readonly announcement = computed(() => {
    const bar = this.settingsSignal()?.announcement_bar;
    if (!bar?.enabled) return null;
    const draft = this.draftDesign();
    const text = draft
      ? draft.announcement_text?.[this.i18n.language()]?.trim() ||
        ('fallback_text' in bar ? bar.fallback_text : bar.text)
      : bar.text;
    return text ? { ...bar, text } : null;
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
    effect(() => {
      const language = this.i18n.language();
      untracked(() => this.refreshMenus(language));
    });
    if (this.document.defaultView) {
      merge(
        fromEvent(this.document.defaultView, 'focus'),
        fromEvent(this.document.defaultView, 'online'),
        fromEvent(this.document, 'visibilitychange'),
      ).pipe(
        filter(() => this.document.visibilityState === 'visible'),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(() => {
        this.refreshSettings();
        this.refreshMenus();
      });
      fromEvent(this.document.defaultView, 'offline')
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          this.buyerCapabilities.set(undefined);
          this.refreshSettingsAfter = 0;
        });
    }
    this.destroyRef.onDestroy(() => clearTimeout(this.refreshTimer));
  }

  sectionVisible(key: StorefrontSectionKey): boolean {
    return this.design()?.sections?.[key] !== false;
  }

  previewCmsMenu(menu: NavigationMenu | null): void {
    this.cmsDraftMenu.set(menu);
  }

  previewDesign(design: StorefrontDesign, banners?: Banner[]): void {
    this.draftDesign.set(design);
    this.draftBanners.set(banners ?? null);
  }

  previewHome(home: StorefrontHomePreview): void {
    this.draftHome.set(home);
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

  load(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.fetchSettings();
  }

  private refreshSettings(): void {
    if (this.fetchingSettings || Date.now() < this.refreshSettingsAfter) return;
    this.fetchSettings(new HttpContext().set(SILENT_BACKGROUND_REQUEST, true));
  }

  private fetchSettings(context?: HttpContext): void {
    this.fetchingSettings = true;
    this.api
      .settings(context)
      .pipe(
        timeout({ first: 10_000 }),
        catchError(() => of(undefined)),
        switchMap((settings) => {
          const capabilities = settings?.buyer_capabilities;
          this.buyerCapabilities.set(
            this.document.defaultView?.navigator.onLine !== false && typeof capabilities?.flash_sales === 'boolean'
              ? capabilities
              : undefined,
          );
          this.refreshSettingsAfter = Date.now() + (settings ? SETTINGS_REFRESH_MS : SETTINGS_RETRY_MS);
          return settings || this.settings()
            ? of(settings)
            : this.api.publishedDesign().pipe(timeout({ first: 10_000 }), catchError(() => of(undefined)));
        }),
        finalize(() => { this.fetchingSettings = false; }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (settings) => {
          if (settings) this.settingsSignal.set(settings);
          if (settings && 'default_locale' in settings) {
            this.i18n.useTenantDefault(settings.default_locale === 'ar' ? 'ar' : 'en');
          }
          this.settingsLoadedSignal.set(true);
          this.scheduleSettingsRefresh();
        },
      });
  }

  private scheduleSettingsRefresh(): void {
    if (!this.document.defaultView) return;
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      if (this.document.visibilityState === 'visible') this.refreshSettings();
    }, Math.max(0, this.refreshSettingsAfter - Date.now()));
  }

  refreshMenus(language = this.i18n.language()): void {
    const changedLanguage = this.menuLanguage !== language;
    if (!changedLanguage && (this.menuRequest?.closed === false || Date.now() < this.nextMenuRetry)) {
      return;
    }
    this.menuRequest?.unsubscribe();
    this.menuLanguage = language;
    if (changedLanguage) {
      this.headerMenuSignal.set(null);
      this.footerMenuSignal.set(null);
      this.mobileMenuSignal.set(null);
      this.policyLinks.set(null);
      this.menusLoaded.set(false);
    }

    this.menuRequest = this.reference.read('configuration', { name: 'navigation-menus', language }, () =>
      this.api.navigationMenus().pipe(
        catchError((error: { status?: number }) => error.status === 404 ? forkJoin({
          header: this.api.navigation('header').pipe(catchError(() => of(undefined))),
          footer: this.api.navigation('footer').pipe(catchError(() => of(undefined))),
          mobile: this.api.navigation('mobile').pipe(catchError(() => of(undefined))),
        }) : of(undefined)),
      ),
    ).pipe(
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((menus) => {
      this.headerMenuSignal.set(menus?.header ?? null);
      this.footerMenuSignal.set(menus?.footer ?? null);
      this.mobileMenuSignal.set(menus?.mobile ?? null);
      this.policyLinks.set(menus && 'policies' in menus
        ? menus.policies ?? null
        : menus ? { terms: '/page/terms', privacy: '/page/privacy' } : null);
      this.menusLoaded.set(true);
      this.nextMenuRetry = menus ? 0 : Date.now() + 15_000;
    });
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

export function menuItems(menu: NavigationMenu | null): NavigationMenuItem[] {
  return menu?.tree ?? menu?.items ?? [];
}
