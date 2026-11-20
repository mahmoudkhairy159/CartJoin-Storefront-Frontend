import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { catchError, of } from 'rxjs';

import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { ReferenceApi } from '@core/api/reference.api';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { StorefrontSettingsStore, menuItems } from '@core/state/storefront-settings.store';
import { Currency } from '@domain/models/customer.model';
import { cmsPagePath } from '@features/cms/cms-paths';
import { CmsMenuComponent } from '../cms-menu/cms-menu.component';

interface SocialLink {
  key: string;
  label: string;
  url: string;
}

/**
 * `<app-footer>` — five columns (brand + socials, Shop, Help, Account,
 * Journal newsletter + currency chips), the giant outlined wordmark and the
 * copyright line. Currency chips patch `PreferencesStore.currencyId` and
 * reload so every server-side money value re-renders in the new currency.
 */
@Component({
  selector: 'app-footer',
  imports: [RouterLink, TranslatePipe, CmsMenuComponent],
  template: `
    <footer class="site">
      <div class="wrap">
        <div class="foot">
          <div>
            <a class="logo" routerLink="/">
              <img
                class="cartjoin-mark"
                [src]="designLogo() || 'cartjoin-mark.svg'"
                width="32"
                height="32"
                alt=""
                aria-hidden="true"
              />
              <bdi>{{ siteName() }}</bdi>
            </a>
            <p class="muted blurb">{{ 'footer.blurb' | translate }}</p>
            @if (socials().length) {
              <div class="chips">
                @for (s of socials(); track s.key) {
                  <a class="chip" [href]="s.url" target="_blank" rel="noopener">{{ s.label }}</a>
                }
              </div>
            }
          </div>
          <div>
            <h5>{{ 'footer.shop' | translate }}</h5>
            @if (shopLinks().length) {
              <app-cms-menu [items]="shopLinks()" />
            } @else {
              <a routerLink="/shop">{{ 'footer.allProducts' | translate }}</a>
              <a routerLink="/brands">{{ 'nav.brands' | translate }}</a>
              <a routerLink="/vendor">{{ 'nav.vendors' | translate }}</a>
              <a routerLink="/flash">{{ 'nav.flash' | translate }}</a>
              <a routerLink="/journal">{{ 'nav.journal' | translate }}</a>
            }
          </div>
          <div>
            <h5>{{ 'footer.help' | translate }}</h5>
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
          </div>
          <div>
            <h5>{{ 'footer.account' | translate }}</h5>
            <a routerLink="/account">{{ 'footer.overview' | translate }}</a>
            <a routerLink="/account/orders">{{ 'footer.invoices' | translate }}</a>
            <a routerLink="/account/wallet">{{ 'footer.wallet' | translate }}</a>
            <a routerLink="/account/loyalty">{{ 'footer.loyalty' | translate }}</a>
            <a routerLink="/account/gift-cards">{{ 'footer.giftCards' | translate }}</a>
          </div>
          <div>
            <h5>{{ 'footer.journal' | translate }}</h5>
            <p class="journal">{{ 'footer.journalBlurb' | translate }}</p>
            <form class="news" (submit)="joinNewsletter($event)">
              <label class="sr-only" for="newsletter-email">{{
                'footer.emailPlaceholder' | translate
              }}</label>
              <input
                id="newsletter-email"
                type="email"
                name="email"
                required
                [placeholder]="'footer.emailPlaceholder' | translate"
              />
              <button type="submit">{{ 'footer.join' | translate }}</button>
            </form>
            @if (currencies().length > 1) {
              <div
                class="chips currencies"
                role="group"
                [attr.aria-label]="'footer.currency' | translate"
              >
                @for (c of visibleCurrencies(); track c.id) {
                  <button
                    type="button"
                    class="chip"
                    [class.on]="isCurrent(c)"
                    (click)="selectCurrency(c)"
                  >
                    {{ c.code }}
                  </button>
                }
                @if (currencies().length > visibleCurrencies().length) {
                  <button
                    type="button"
                    class="chip"
                    (click)="currenciesExpanded.set(!currenciesExpanded())"
                  >
                    {{ (currenciesExpanded() ? 'footer.less' : 'footer.more') | translate }}
                  </button>
                }
              </div>
            }
          </div>
        </div>
        <div class="giant" aria-hidden="true">{{ siteName() }}</div>
        <div class="foot-bottom">
          <span>{{ copyright() }}</span>
          <button type="button" class="measurement-control" (click)="measurement.manage()">{{ 'shoppingMeasurement.manage' | translate }}@if(measurement.stopPending()){ <span aria-live="polite"> · {{ 'shoppingMeasurement.stopPendingShort' | translate }}</span> }</button>
          <span>{{ 'app.tagline' | translate }}</span>
        </div>
      </div>
    </footer>
  `,
  styles: `
    .measurement-control { background:transparent; border:0; color:inherit; font:inherit; padding:8px; min-block-size:44px; text-decoration:underline; text-underline-offset:4px; cursor:pointer; }
    :host {
      display: block;
    }

    footer.site {
      margin-block-start: 80px;
      border-block-start: 1px solid var(--line);
      background: var(--paper-2);
    }

    .foot {
      display: grid;
      grid-template-columns: 2fr 1fr 1fr 1fr 1.4fr;
      gap: 32px;
      padding-block: 64px;

      h5 {
        font-size: 12px;
        letter-spacing: 0;
        text-transform: none;
        color: var(--ink-2);
        margin-block-end: 16px;
        font-weight: 500;
      }

      a:not(.logo):not(.chip) {
        display: block;
        padding: 4px 0;
        font-size: 14px;
        color: var(--ink-2);
        transition:
          color 160ms var(--ease),
          background-color 160ms var(--ease),
          border-color 160ms var(--ease),
          opacity 160ms var(--ease);

        &:hover {
          color: var(--ink);
        }
      }
    }

    .cartjoin-mark {
      width: 32px;
      height: 32px;
      flex: 0 0 auto;
    }

    .logo {
      font-family: var(--font-display);
      font-size: 26px;
      font-weight: 500;
      letter-spacing: 0;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    .blurb {
      margin-block-start: 16px;
      max-width: 34ch;
      font-size: 14px;
    }

    .journal {
      font-size: 14px;
      color: var(--ink-2);
      margin-block-end: 16px;
    }

    .chips {
      display: flex;
      gap: 8px;
      margin-block-start: 20px;
      flex-wrap: wrap;
    }

    .currencies {
      margin-block-start: 16px;
    }

    .news {
      flex-wrap: wrap;
      input,
      button {
        min-height: 44px;
      }
      display: flex;
      gap: 8px;

      input {
        flex: 1;
        border: 1px solid var(--line);
        border-radius: 8px;
        background: var(--paper-3);
        padding: 12px 16px;
        outline: 0;
        min-width: 0;
      }

      button {
        border-radius: 8px;
        background: var(--ink);
        color: var(--paper);
        padding: 0 16px;
        font-weight: 500;
      }
    }

    .giant {
      font-family: var(--font-display);
      font-size: clamp(36px, 6vw, 72px);
      line-height: 1.2;
      letter-spacing: 0;
      color: var(--ink-2);
      text-align: center;
      padding-block-start: 20px;
      user-select: none;

      font-weight: 400;
    }

    .foot-bottom {
      display: flex;
      justify-content: space-between;
      padding-block: 24px;
      border-block-start: 1px solid var(--line);
      font-size: 12px;
      color: var(--ink-2);
      flex-wrap: wrap;
      gap: 12px;
    }

    @media (max-width: 1100px) {
      .foot {
        grid-template-columns: 1fr 1fr 1fr;
      }
    }

    @media (max-width: 600px) {
      .foot {
        grid-template-columns: 1fr;
      }
      .foot a {
        min-height: 44px;
        display: flex;
        align-items: center;
      }
    }

    @media (min-width: 601px) and (max-width: 860px) {
      .foot {
        grid-template-columns: 1fr 1fr;
        padding-block: 48px;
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
  readonly designLogo = this.settings.designLogo;
  private readonly reference = inject(ReferenceApi);
  private readonly prefs = inject(PreferencesStore);
  private readonly toast = inject(ToastService);

  readonly currencies = signal<Currency[]>([]);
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
    Object.entries(this.settings.settings()?.social_links ?? {})
      .filter(([, url]) => typeof url === 'string' && /^https?:\/\//i.test(url))
      .map(([key, url]) => ({ key, url, label: key.charAt(0).toUpperCase() + key.slice(1) })),
  );
  readonly copyright = computed(
    () =>
      this.settings.settings()?.footer_copyright_text ||
      `© ${new Date().getFullYear()} ${this.siteName()}`,
  );

  constructor() {
    this.reference
      .currencies()
      .pipe(
        catchError(() => of([] as Currency[])),
        takeUntilDestroyed(),
      )
      .subscribe((list) => this.currencies.set(list));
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
    return ranked.slice(0, FooterComponent.POPULAR_CURRENCIES.length + extra);
  });

  private popularityRank(currency: Currency): number {
    const index = FooterComponent.POPULAR_CURRENCIES.indexOf(currency.code);
    return index === -1 ? FooterComponent.POPULAR_CURRENCIES.length : index;
  }

  isCurrent(currency: Currency): boolean {
    const selected = this.prefs.currencyId();
    return selected ? selected === currency.id : !!currency.is_default;
  }

  selectCurrency(currency: Currency): void {
    if (this.isCurrent(currency)) {
      return;
    }
    this.prefs.patch({ currencyId: currency.id });

  }

  joinNewsletter(event: Event): void {
    event.preventDefault();
    (event.target as HTMLFormElement | null)?.reset();
    this.toast.show('footer.newsletterNoted');
  }
}
