import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { catchError, of } from 'rxjs';

import { ReferenceApi } from '@core/api/reference.api';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { Currency } from '@domain/models/customer.model';
import { NavigationMenuItem } from '@domain/models/storefront.model';
import { RevealStaggerDirective } from '@shared/effects/reveal.directive';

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
  imports: [RouterLink, TranslatePipe, RevealStaggerDirective],
  template: `
    <footer class="site">
      <div class="wrap">
        <div class="foot" appRevealStagger>
          <div>
            <a class="logo" routerLink="/">Noor<b></b>Market</a>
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
            @for (item of shopLinks(); track item.url + item.label) {
              @if (isExternal(item.url)) {
                <a [href]="item.url" [target]="item.target || '_self'" rel="noopener">{{ item.label }}</a>
              } @else {
                <a [routerLink]="item.url">{{ item.label }}</a>
              }
            } @empty {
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
            <a routerLink="/faqs">{{ 'footer.helpCentre' | translate }}</a>
            <a routerLink="/account/returns">{{ 'footer.returns' | translate }}</a>
            <a routerLink="/branches">{{ 'footer.branches' | translate }}</a>
            <a routerLink="/page/terms">{{ 'footer.terms' | translate }}</a>
            <a routerLink="/page/privacy">{{ 'footer.privacy' | translate }}</a>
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
              <input type="email" name="email" required [placeholder]="'footer.emailPlaceholder' | translate" [attr.aria-label]="'footer.emailPlaceholder' | translate" />
              <button type="submit">{{ 'footer.join' | translate }}</button>
            </form>
            @if (currencies().length > 1) {
              <div class="chips currencies" role="group" [attr.aria-label]="'footer.currency' | translate">
                @for (c of currencies(); track c.id) {
                  <button type="button" class="chip" [class.on]="isCurrent(c)" (click)="selectCurrency(c)">{{ c.code }}</button>
                }
              </div>
            }
          </div>
        </div>
        <div class="giant" aria-hidden="true">Noor Market</div>
        <div class="foot-bottom">
          <span>{{ copyright() }}</span>
          <span>{{ 'app.tagline' | translate }}</span>
        </div>
      </div>
    </footer>
  `,
  styles: `
    :host {
      display: block;
    }

    footer.site {
      margin-top: 80px;
      border-top: 1px solid var(--line);
      background: var(--paper-2);
    }

    .foot {
      display: grid;
      grid-template-columns: 2fr 1fr 1fr 1fr 1.4fr;
      gap: 32px;
      padding-block: 64px;

      h5 {
        font-size: 11px;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: var(--ink-3);
        margin-bottom: 16px;
        font-weight: 600;
      }

      a:not(.logo):not(.chip) {
        display: block;
        padding: 5px 0;
        font-size: 14px;
        color: var(--ink-2);
        transition: color 0.2s;

        &:hover {
          color: var(--ink);
        }
      }
    }

    .logo {
      font-family: var(--font-display);
      font-size: 26px;
      font-weight: 800;
      letter-spacing: -0.04em;
      display: inline-flex;
      align-items: center;
      gap: 8px;

      b {
        display: inline-block;
        width: 10px;
        height: 10px;
        background: var(--accent);
        border-radius: 50%;
        position: relative;
        top: -8px;
      }
    }

    .blurb {
      margin-top: 14px;
      max-width: 34ch;
      font-size: 14px;
    }

    .journal {
      font-size: 14px;
      color: var(--ink-2);
      margin-bottom: 14px;
    }

    .chips {
      display: flex;
      gap: 8px;
      margin-top: 20px;
      flex-wrap: wrap;
    }

    .currencies {
      margin-top: 18px;
    }

    .news {
      display: flex;
      border: 1px solid var(--ink);
      border-radius: var(--radius-pill);
      overflow: hidden;

      input {
        flex: 1;
        border: 0;
        background: transparent;
        padding: 12px 16px;
        outline: 0;
        min-width: 0;
      }

      button {
        background: var(--ink);
        color: var(--paper);
        padding: 0 18px;
        font-weight: 700;
      }
    }

    .giant {
      font-family: var(--font-display);
      font-size: clamp(60px, 14vw, 220px);
      line-height: 0.8;
      letter-spacing: -0.04em;
      color: var(--paper-3);
      text-align: center;
      padding-top: 20px;
      user-select: none;
      -webkit-text-stroke: 1px var(--line);
      font-weight: 300;
    }

    .foot-bottom {
      display: flex;
      justify-content: space-between;
      padding-block: 22px;
      border-top: 1px solid var(--line);
      font-size: 12px;
      color: var(--ink-3);
      flex-wrap: wrap;
      gap: 12px;
    }

    @media (max-width: 1100px) {
      .foot {
        grid-template-columns: 1fr 1fr 1fr;
      }
    }

    @media (max-width: 860px) {
      .foot {
        grid-template-columns: 1fr 1fr;
        padding-block: 48px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FooterComponent {
  private readonly settings = inject(StorefrontSettingsStore);
  private readonly reference = inject(ReferenceApi);
  private readonly prefs = inject(PreferencesStore);
  private readonly toast = inject(ToastService);
  private readonly document = inject(DOCUMENT);

  readonly currencies = signal<Currency[]>([]);
  readonly shopLinks = computed<NavigationMenuItem[]>(() => this.settings.footerMenu()?.items ?? []);
  readonly socials = computed<SocialLink[]>(() =>
    Object.entries(this.settings.settings()?.social_links ?? {})
      .filter(([, url]) => typeof url === 'string' && /^https?:\/\//i.test(url))
      .map(([key, url]) => ({ key, url, label: key.charAt(0).toUpperCase() + key.slice(1) })),
  );
  readonly copyright = computed(
    () => this.settings.settings()?.footer_copyright_text || `© ${new Date().getFullYear()} Noor Market`,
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

  isExternal(url: string): boolean {
    return /^https?:\/\//i.test(url);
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
    this.document.location.reload();
  }

  joinNewsletter(event: Event): void {
    event.preventDefault();
    (event.target as HTMLFormElement | null)?.reset();
    this.toast.show('footer.newsletterNoted');
  }
}
