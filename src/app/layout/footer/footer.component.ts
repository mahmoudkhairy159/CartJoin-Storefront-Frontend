import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { ReferenceApi } from '@core/api/reference.api';
import { Pagination } from '@core/models/paginated.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { StorefrontSettingsStore, menuItems } from '@core/state/storefront-settings.store';
import { Currency } from '@domain/models/customer.model';
import { cmsPagePath } from '@features/cms/cms-paths';
import { CmsMenuComponent } from '../cms-menu/cms-menu.component';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';

interface SocialLink {
  key: string;
  label: string;
  url: string;
}

/**
 * `<app-footer>` — the tenant's name or logo and socials, then Shop, Help and
 * Account link columns, the currency picker and the copyright line. Currency
 * chips patch `PreferencesStore.currencyId` so server-side money re-renders.
 * No newsletter form: the backend has no guest newsletter endpoint.
 */
@Component({
  selector: 'app-footer',
  host: { '(focusin)': 'currencyVisible.set(true)' },
  imports: [AppImageComponent, RouterLink, TranslatePipe, CmsMenuComponent, PageNavComponent],
  template: `
    @let storeName = siteName() || ('app.name' | translate);
    <footer class="site">
      <div class="wrap">
        <div class="foot">
          <div class="brand">
            <a class="logo" routerLink="/" [attr.aria-label]="storeName">
              @if (logoUrl(); as url) {
                <img appImage [appImagePlaceholder]="true" [src]="url" alt="" height="32" />
              }
              @if (!logoUrl() || siteName()) {
                <bdi>{{ storeName }}</bdi>
              }
            </a>
            @if (socials().length) {
              <div class="chips">
                @for (s of socials(); track s.key) {
                  <a class="chip" [href]="s.url" target="_blank" rel="noopener">{{ s.label }}</a>
                }
              </div>
            }
          </div>
          <nav [attr.aria-label]="'footer.shop' | translate">
            <h2>{{ 'footer.shop' | translate }}</h2>
            @if (shopLinks().length) {
              <app-cms-menu [items]="shopLinks()" />
            } @else {
              <a routerLink="/shop">{{ 'footer.allProducts' | translate }}</a>
              <a routerLink="/brands">{{ 'nav.brands' | translate }}</a>
              <a routerLink="/vendor">{{ 'nav.vendors' | translate }}</a>
              @if (flashSalesAvailable()) {
                <a routerLink="/flash">{{ 'nav.flash' | translate }}</a>
              }
              <a routerLink="/journal">{{ 'nav.journal' | translate }}</a>
            }
          </nav>
          <nav [attr.aria-label]="'footer.help' | translate">
            <h2>{{ 'footer.help' | translate }}</h2>
            <a routerLink="/account/support">{{ 'footer.support' | translate }}</a>
            <a routerLink="/track">{{ 'guestTracking.title' | translate }}</a>
            <a routerLink="/faqs">{{ 'footer.helpCentre' | translate }}</a>
            <a routerLink="/account/returns">{{ 'footer.returns' | translate }}</a>
            <a routerLink="/branches">{{ 'footer.branches' | translate }}</a>
            @if (termsLink(); as terms) {
              <a [routerLink]="terms">{{ 'footer.terms' | translate }}</a>
            }
            @if (privacyLink(); as privacy) {
              <a [routerLink]="privacy">{{ 'footer.privacy' | translate }}</a>
            }
          </nav>
          <nav [attr.aria-label]="'footer.account' | translate">
            <h2>{{ 'footer.account' | translate }}</h2>
            <a routerLink="/account">{{ 'footer.overview' | translate }}</a>
            <a routerLink="/account/orders">{{ 'footer.invoices' | translate }}</a>
            <a routerLink="/account/wallet">{{ 'footer.wallet' | translate }}</a>
            <a routerLink="/account/loyalty">{{ 'footer.loyalty' | translate }}</a>
            <a routerLink="/account/gift-cards">{{ 'footer.giftCards' | translate }}</a>
          </nav>
          @if (currencies().length || !isCurrent(null) || currencyFailed()) {
            <div>
              <h2 id="footer-currency">{{ 'footer.currency' | translate }}</h2>
              <div class="chips currencies" role="group" aria-labelledby="footer-currency">
                <button type="button" class="chip" data-testid="footer-currency-default"
                  [attr.aria-pressed]="isCurrent(null)" (click)="selectCurrency(null)">
                  {{ 'account.storeDefault' | translate }}
                </button>
                @for (c of visibleCurrencies(); track c.id) {
                  <button
                    type="button"
                    class="chip"
                    [attr.aria-pressed]="isCurrent(c)"
                    (click)="selectCurrency(c)"
                  >
                    {{ c.code }}
                  </button>
                }
                @if (currencies().length > visibleCurrencies().length || currenciesExpanded() || (currencyPagination()?.last_page ?? 0) > 1) {
                  <button
                    type="button"
                    class="chip"
                    [attr.aria-expanded]="currenciesExpanded()"
                    (click)="toggleCurrencies()"
                  >
                    {{ (currenciesExpanded() ? 'footer.less' : 'footer.more') | translate }}
                  </button>
                }
              </div>
              @if (currencyFailed()) {
                <div class="chips currency-error">
                  <span role="status">{{ (currencyLoading() ? 'common.loading' : 'footer.currencyFailed') | translate }}</span>
                  <button type="button" class="chip" data-testid="footer-currency-retry"
                    [disabled]="currencyLoading()" (click)="retryCurrencies()">
                    {{ 'errors.retry' | translate }}
                  </button>
                </div>
              } @else if (currenciesExpanded()) {
                <app-page-nav [pagination]="currencyPagination()" [busy]="currencyLoading()" (pageChange)="currencyPage.set($event)" />
              }
            </div>
          }
        </div>
        <div class="foot-bottom">
          <span>{{ copyrightText() || '© ' + year + ' ' + storeName }}</span>
          <button type="button" class="measurement-control" (click)="measurement.manage()">
            {{ 'shoppingMeasurement.manage' | translate }}
            @if (measurement.stopPending()) {
              <span aria-live="polite">· {{ 'shoppingMeasurement.stopPendingShort' | translate }}</span>
            }
          </button>
        </div>
      </div>
    </footer>
  `,
  styles: `
    :host {
      display: block;
    }

    footer.site {
      margin-block-start: var(--cj-space-20);
      border-block-start: 1px solid var(--hairline);
      background: var(--sunken);
    }

    .foot {
      display: grid;
      grid-template-columns: 2fr repeat(3, 1fr) 1.4fr;
      gap: var(--cj-space-8);
      padding-block: var(--cj-space-16) var(--cj-space-12);

      h2 {
        font: 500 var(--cj-text-sm) / 1.4 var(--font-body);
        color: var(--muted);
        margin-block-end: var(--cj-space-2);
      }

      nav a {
        display: flex;
        align-items: center;
        min-height: var(--cj-size-touch);
        font-size: var(--cj-text-md);
        color: var(--text);
        transition: color var(--dur-fast) var(--ease);

        &:hover {
          color: var(--ink);
          text-decoration: underline;
          text-underline-offset: 4px;
        }
      }
    }

    .logo {
      display: inline-flex;
      align-items: center;
      gap: var(--cj-space-2);
      min-height: var(--cj-size-touch);
      font: 600 var(--cj-text-xl) / 1.2 var(--font-body);
      color: var(--ink);

      img {
        block-size: 32px;
        inline-size: clamp(48px, 10vw, 120px);
        object-fit: contain;
      }
    }

    .chips {
      display: flex;
      gap: var(--cj-space-2);
      margin-block-start: var(--cj-space-5);
      flex-wrap: wrap;
    }

    .currencies {
      margin-block-start: var(--cj-space-2);
    }

    .currency-error {
      margin-block-start: var(--cj-space-3);
      align-items: center;
      font-size: var(--cj-text-sm);
    }

    .foot-bottom {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-block: var(--cj-space-4);
      /* The centred wrapper and its gutter already provide some or all of the clearance. */
      padding-inline-start: max(0px, var(--footer-back-top-clearance, 0px) - var(--gutter) - max(0px, (100vw - var(--maxw)) / 2));
      border-block-start: 1px solid var(--hairline);
      font-size: var(--cj-text-sm);
      color: var(--muted);
      flex-wrap: wrap;
      gap: var(--cj-space-3);
      overflow-wrap: anywhere;
    }

    .measurement-control {
      min-block-size: var(--cj-size-touch);
      padding: 0;
      background: transparent;
      border: 0;
      color: inherit;
      font: inherit;
      text-decoration: underline;
      text-underline-offset: 4px;
      cursor: pointer;

      &:hover {
        color: var(--ink);
      }
    }

    @media (max-width: 1279.98px) {
      .foot {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      .brand {
        grid-column: 1 / -1;
      }
    }

    @media (max-width: 767.98px) {
      .foot {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--cj-space-6);
        padding-block: var(--cj-space-10) var(--cj-space-8);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FooterComponent {
  readonly measurement = inject(ShoppingMeasurementStore);
  /** Codes surfaced first in the footer strip, in this order. */
  private static readonly POPULAR_CURRENCIES: readonly string[] = [
    'EGP',
    'USD',
    'EUR',
    'GBP',
    'SAR',
    'AED',
  ];

  private readonly settings = inject(StorefrontSettingsStore);
  readonly siteName = this.settings.siteName;
  readonly logoUrl = this.settings.logoUrl;
  readonly flashSalesAvailable = this.settings.flashSalesAvailable;
  private readonly reference = inject(ReferenceApi);
  private readonly prefs = inject(PreferencesStore);

  readonly currencyVisible = signal(typeof IntersectionObserver === 'undefined');
  readonly currencies = signal<Currency[]>([]);
  readonly currencyPage = signal(1);
  readonly currencyPagination = signal<Pagination | null>(null);
  readonly currencyLoading = signal(true);
  readonly currencyFailed = signal(false);
  private readonly currencyRetry = signal(0);
  private readonly currentCurrency = signal<Currency | null>(null);
  readonly currenciesExpanded = signal(false);
  readonly shopLinks = computed(() => menuItems(this.settings.footerMenu()));
  private readonly router = inject(Router);
  private readonly origin = inject(DOCUMENT).location.origin;
  readonly termsLink = computed(() => this.policyRoute(this.settings.policies()?.terms));
  readonly privacyLink = computed(() => this.policyRoute(this.settings.policies()?.privacy));

  private policyRoute(path: string | null | undefined) {
    const url = cmsPagePath(path, this.origin);
    return url ? this.router.parseUrl(url.pathname + url.search) : null;
  }
  readonly socials = computed<SocialLink[]>(() =>
    Object.entries(this.footerValue('social_links') ?? {})
      .filter(([, url]) => typeof url === 'string' && /^https?:\/\//i.test(url))
      .map(([key, url]) => ({ key, url, label: key.charAt(0).toUpperCase() + key.slice(1) })),
  );
  readonly copyrightText = computed(() => this.footerValue('footer_copyright_text') || null);

  private footerValue<K extends 'social_links' | 'footer_copyright_text'>(key: K) {
    const footer = this.settings.design()?.footer;
    return footer && Object.hasOwn(footer, key) ? footer[key] : this.settings.settings()?.[key];
  }
  readonly year = new Date().getFullYear();

  constructor() {
    const host = inject(ElementRef<HTMLElement>);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (this.currencyVisible()) return;
      const observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        this.currencyVisible.set(true);
      });
      observer.observe(host.nativeElement);
      destroyRef.onDestroy(() => observer.disconnect());
    });

    effect((cleanup) => {
      if (!this.currencyVisible()) return;
      this.prefs.language();
      this.currencyRetry();
      this.currencyLoading.set(true);
      const request = this.reference.currencyPage(this.currencyPage()).subscribe({
        next: (page) => {
          this.currencies.set(page.items);
          this.currencyPagination.set(page.pagination);
          this.currencyLoading.set(false);
          this.currencyFailed.set(false);
        },
        error: () => {
          this.currencyLoading.set(false);
          this.currencyFailed.set(true);
        },
      });
      cleanup(() => request.unsubscribe());
    });

    effect((cleanup) => {
      if (!this.currencyVisible()) return;
      this.prefs.language();
      const id = this.prefs.currencyId();
      const present = this.currencies().find((currency) => currency.id === id);
      if (!id || present) {
        this.currentCurrency.set(present ?? null);
        return;
      }
      const request = this.reference.currency(id).subscribe({
        next: (currency) => this.currentCurrency.set(currency),
        error: () => this.currentCurrency.set(null),
      });
      cleanup(() => request.unsubscribe());
    });
  }

  /**
   * Popular codes lead the strip and everything else follows alphabetically;
   * collapsed it shows the popular set (plus the active currency when it is
   * not popular), expanded it shows the whole list.
   */
  readonly visibleCurrencies = computed<Currency[]>(() => {
    const ranked = [...this.currencies()].sort(
      (a, b) => this.popularityRank(a) - this.popularityRank(b) || a.code.localeCompare(b.code),
    );
    if (this.currenciesExpanded()) {
      return ranked;
    }
    const active = ranked.find((c) => this.isCurrent(c));
    const extra =
      active && this.popularityRank(active) >= FooterComponent.POPULAR_CURRENCIES.length ? 1 : 0;
    const visible = ranked.slice(0, FooterComponent.POPULAR_CURRENCIES.length + extra);
    const selected = this.currentCurrency();
    return selected && this.isCurrent(selected) && !visible.some((currency) => currency.id === selected.id)
      ? [...visible, selected]
      : visible;
  });

  toggleCurrencies(): void {
    this.currenciesExpanded.update((expanded) => !expanded);
    if (!this.currenciesExpanded()) this.currencyPage.set(1);
  }

  retryCurrencies(): void {
    if (this.currencyFailed() && !this.currencyLoading()) this.currencyRetry.update((attempt) => attempt + 1);
  }

  private popularityRank(currency: Currency): number {
    const index = FooterComponent.POPULAR_CURRENCIES.indexOf(currency.code);
    return index === -1 ? FooterComponent.POPULAR_CURRENCIES.length : index;
  }

  isCurrent(currency: Currency | null): boolean {
    return this.prefs.currencyId() === (currency?.id ?? null);
  }

  selectCurrency(currency: Currency | null): void {
    if (this.isCurrent(currency)) {
      return;
    }
    this.prefs.patch({ currencyId: currency?.id ?? null });
  }

}
