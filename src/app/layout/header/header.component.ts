import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Heart, LucideAngularModule, Moon, Search, ShoppingBag, Sun, UserRound } from 'lucide-angular';

import { SessionStore } from '@core/auth/session.store';
import { I18nService } from '@core/i18n/i18n.service';
import { ThemeService } from '@core/preferences/theme.service';
import { CartStore } from '@core/state/cart.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { NavigationMenuItem } from '@domain/models/storefront.model';
import { CartFxService } from '@shared/effects/cart-fx.service';
import { provideLucideIcons } from '@shared/icons';
import { PaletteService } from '../palette/palette.service';

/**
 * `<app-header>` — the floating glass pill nav: Shop (with mega menu),
 * Vendors, Flash (accent), Journal · logo · search (opens ⌘K), language,
 * theme, wishlist, account and cart (badge bumps on `CartStore.bumpVersion`
 * and when the flying dot lands). Mega menu columns: CMS `header` menu,
 * static Collections, editor's pick tile.
 */
@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive, TranslatePipe, LucideAngularModule],
  providers: [provideLucideIcons({ Search, Heart, UserRound, ShoppingBag, Sun, Moon })],
  host: { '(document:click)': 'onDocumentClick($event)' },
  template: `
    <header class="site">
      <div class="wrap nav">
        <nav class="left" [attr.aria-label]="'nav.shop' | translate">
          <a class="link" routerLink="/shop" routerLinkActive="active" (mouseenter)="openMega()" (focus)="openMega()">
            {{ 'nav.shop' | translate }}
          </a>
          <a class="link" routerLink="/vendor" routerLinkActive="active" (mouseenter)="closeMega()">{{ 'nav.vendors' | translate }}</a>
          <a class="link accent" routerLink="/flash" routerLinkActive="active" (mouseenter)="closeMega()">{{ 'nav.flash' | translate }}</a>
          <a class="link" routerLink="/journal" routerLinkActive="active" (mouseenter)="closeMega()">{{ 'nav.journal' | translate }}</a>
        </nav>

        <a class="logo" routerLink="/" [attr.aria-label]="logoUrl() ? ('app.name' | translate) : 'CartJoin'">
          @if (logoUrl(); as url) {
            <img [src]="url" alt="" />
          } @else {
            <img class="cartjoin-mark" src="cartjoin-mark.svg" width="32" height="32" alt="" />
            CartJoin
          }
        </a>

        <div class="right">
          <button type="button" class="search" (click)="palette.open()" [attr.aria-label]="'header.openSearch' | translate">
            <lucide-icon name="search" />
            <span class="ph">{{ 'nav.search' | translate }}</span>
            <kbd>⌘K</kbd>
          </button>
          <button type="button" class="icon-btn lang" (click)="i18n.toggle()" [attr.aria-label]="'nav.language' | translate">
            {{ i18n.language() === 'en' ? 'ع' : 'EN' }}
          </button>
          <button type="button" class="icon-btn" (click)="theme.toggle()" [attr.aria-label]="'header.toggleTheme' | translate">
            <lucide-icon [name]="theme.theme() === 'noir' ? 'sun' : 'moon'" />
          </button>
          <a class="icon-btn" routerLink="/account/wishlist" [attr.aria-label]="'nav.wishlist' | translate">
            <lucide-icon name="heart" />
            @if (wishlist.count(); as n) {
              <span class="count">{{ n }}</span>
            }
          </a>
          <a class="icon-btn" [routerLink]="accountLink()" [attr.aria-label]="'nav.account' | translate">
            <lucide-icon name="user-round" />
          </a>
          <a class="icon-btn" routerLink="/cart" #cartAnchor data-cart-anchor [attr.aria-label]="'nav.cart' | translate">
            <lucide-icon name="shopping-bag" />
            @if (cart.count(); as n) {
              <span class="count" [class.bump]="bumping()">{{ n }}</span>
            }
          </a>
        </div>

        <div class="mega" [class.open]="megaOpen()" (mouseenter)="openMega()" (mouseleave)="closeMega()">
          <div class="inner">
            <div>
              <h5>{{ 'header.mega.departments' | translate }}</h5>
              @for (item of menuItems(); track item.url + item.label) {
                @if (isExternal(item.url)) {
                  <a [href]="item.url" [target]="item.target || '_self'" rel="noopener">{{ item.label }}</a>
                } @else {
                  <a [routerLink]="item.url" (click)="closeMega()">{{ item.label }}</a>
                }
              } @empty {
                <a routerLink="/shop" (click)="closeMega()">{{ 'shop.allProducts' | translate }}</a>
                <a routerLink="/brands" (click)="closeMega()">{{ 'nav.brands' | translate }}</a>
                <a routerLink="/vendor" (click)="closeMega()">{{ 'nav.vendors' | translate }}</a>
              }
            </div>
            <div>
              <h5>{{ 'header.mega.collections' | translate }}</h5>
              <a [routerLink]="'/shop'" [queryParams]="{ sort: 'newest' }" (click)="closeMega()">{{ 'header.mega.newArrivals' | translate }}</a>
              <a [routerLink]="'/shop'" [queryParams]="{ sort: 'popular' }" (click)="closeMega()">{{ 'header.mega.bestsellers' | translate }}</a>
              <a routerLink="/brands" (click)="closeMega()">{{ 'header.mega.brandsAz' | translate }}</a>
              <a routerLink="/flash" class="accent" (click)="closeMega()">{{ 'header.mega.flash' | translate }}</a>
              <a routerLink="/branches" (click)="closeMega()">{{ 'header.mega.branches' | translate }}</a>
            </div>
            <div class="feature">
              <span class="eyebrow">{{ 'header.mega.pick' | translate }}</span>
              <h3 class="display">{{ 'header.mega.pickTitle' | translate }}</h3>
              <a class="btn sm ghost" routerLink="/shop" (click)="closeMega()">{{ 'header.mega.explore' | translate }} <span aria-hidden="true">→</span></a>
            </div>
          </div>
        </div>
      </div>
    </header>
  `,
  styles: `
    :host {
      display: block;
    }

    header.site {
      position: sticky;
      top: 0;
      z-index: 50;
      padding: 10px 0 4px;

      &::before {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(var(--paper), transparent);
        pointer-events: none;
      }
    }

    .nav {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      height: 64px;
      gap: 24px;
      position: relative;
      background: color-mix(in srgb, var(--paper-3) 78%, transparent);
      backdrop-filter: blur(18px);
      border: 1px solid var(--line);
      border-radius: var(--radius-pill);
      padding-inline: 22px;
      box-shadow: var(--shadow-1);
      max-width: calc(var(--maxw) - 2 * var(--gutter));
      margin-inline: auto;
    }

    .left,
    .right {
      display: flex;
      align-items: center;
      gap: 22px;
    }

    .right {
      justify-content: flex-end;
      gap: 10px;
    }

    .cartjoin-mark {
      width: 32px;
      height: 32px;
      flex: 0 0 auto;
    }

    .logo {
      font-family: var(--font-display);
      font-size: 26px;
      font-weight: 800;
      letter-spacing: -0.04em;
      display: flex;
      align-items: center;
      gap: 8px;
      white-space: nowrap;


      img {
        height: 32px;
        width: auto;
      }
    }

    .link {
      font-size: 14px;
      font-weight: 600;
      position: relative;
      padding: 6px 0;
      white-space: nowrap;

      &::after {
        content: '';
        position: absolute;
        inset-inline: 0;
        bottom: 0;
        height: 1.5px;
        background: var(--accent);
        transform: scaleX(0);
        transform-origin: left;
        transition: transform 0.3s var(--ease);
      }

      &:hover::after,
      &.active::after {
        transform: scaleX(1);
      }

      &.accent {
        color: var(--accent);
      }
    }

    :host-context(html[dir='rtl']) .link::after {
      transform-origin: right;
    }

    .search {
      display: flex;
      align-items: center;
      gap: 10px;
      border: 1px solid var(--line);
      border-radius: var(--radius-pill);
      padding: 8px 14px;
      background: var(--paper-3);
      width: 260px;
      transition: width 0.3s var(--ease), border-color 0.3s var(--ease);
      color: var(--ink-3);
      font-size: 14px;
      text-align: start;
      margin-inline-end: 8px;

      .ph {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      kbd {
        font-size: 10px;
        border: 1px solid var(--line);
        padding: 2px 6px;
        border-radius: var(--radius-xs);
        color: var(--ink-3);
        font-family: var(--font-body);
      }

      &:hover,
      &:focus-visible {
        width: 320px;
        border-color: var(--ink);
        color: var(--ink);
      }
    }

    .lang {
      font-size: 12px;
      font-weight: 700;
    }

    .mega {
      position: absolute;
      top: 78px;
      inset-inline: var(--gutter);
      background: var(--paper-3);
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-2);
      opacity: 0;
      transform: translateY(-10px);
      pointer-events: none;
      transition: opacity 0.35s var(--ease), transform 0.45s var(--ease);
      z-index: 5;

      &.open {
        opacity: 1;
        transform: none;
        pointer-events: auto;
      }

      .inner {
        display: grid;
        grid-template-columns: 1.2fr 1fr 1.4fr;
        gap: 32px;
        padding: 32px var(--gutter);

        > div {
          opacity: 0;
          transform: translateY(8px);
          transition: 0.5s var(--ease);
        }
      }

      &.open .inner > div {
        opacity: 1;
        transform: none;

        &:nth-child(2) {
          transition-delay: 0.06s;
        }

        &:nth-child(3) {
          transition-delay: 0.12s;
        }
      }

      h5 {
        font-size: 11px;
        letter-spacing: 0.16em;
        text-transform: uppercase;
        color: var(--ink-3);
        margin-bottom: 14px;
        font-weight: 600;
      }

      a:not(.btn) {
        display: block;
        padding: 6px 0;
        font-size: 15px;
        transition: color 0.2s, padding 0.2s;

        &:hover {
          color: var(--accent);
          padding-inline-start: 6px;
        }

        &.accent {
          color: var(--accent);
        }
      }

      .feature {
        background: var(--paper-2);
        border-radius: var(--radius-md);
        padding: 22px;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        align-items: flex-start;
        min-height: 220px;
        background-image: radial-gradient(120% 80% at 100% 0%, color-mix(in srgb, var(--accent) 35%, transparent), transparent 60%);

        h3 {
          font-size: 30px;
          margin: 6px 0 10px;
        }
      }
    }

    @media (max-width: 1100px) {
      .mega .inner {
        grid-template-columns: 1fr 1fr;
      }

      .mega .feature {
        display: none;
      }
    }

    @media (max-width: 860px) {
      .nav {
        grid-template-columns: auto 1fr auto;
        height: 56px;
        padding-inline: 16px;
      }

      .left,
      .search,
      .mega {
        display: none;
      }

      .logo {
        font-size: 22px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HeaderComponent {
  readonly palette = inject(PaletteService);
  readonly i18n = inject(I18nService);
  readonly theme = inject(ThemeService);
  readonly cart = inject(CartStore);
  readonly wishlist = inject(WishlistStore);
  private readonly session = inject(SessionStore);
  private readonly settings = inject(StorefrontSettingsStore);
  private readonly cartFx = inject(CartFxService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly cartAnchor = viewChild('cartAnchor', { read: ElementRef<HTMLElement> });

  readonly megaOpen = signal(false);
  readonly bumping = signal(false);
  readonly logoUrl = computed(() => this.settings.settings()?.branding?.logo_url ?? null);
  readonly accountLink = computed(() => (this.session.isAuthenticated() ? '/account' : '/auth/sign-in'));
  readonly menuItems = computed<NavigationMenuItem[]>(() => this.settings.headerMenu()?.items ?? []);

  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private bumpTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    let first = true;
    effect(() => {
      this.cart.bumpVersion();
      this.cartFx.bumpTick();
      if (first) {
        first = false;
        return;
      }
      untracked(() => this.bump());
    });
    effect(() => this.cartFx.registerAnchor(this.cartAnchor()?.nativeElement ?? null));
    this.router.events.pipe(takeUntilDestroyed()).subscribe(() => this.closeMega(0));
  }

  openMega(): void {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    this.megaOpen.set(true);
  }

  closeMega(delay = 120): void {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
    }
    this.closeTimer = setTimeout(() => this.megaOpen.set(false), delay);
  }

  onDocumentClick(event: Event): void {
    if (this.megaOpen() && event.target instanceof Node && !this.host.contains(event.target)) {
      this.closeMega(0);
    }
  }

  isExternal(url: string): boolean {
    return /^https?:\/\//i.test(url);
  }

  private bump(): void {
    this.bumping.set(true);
    if (this.bumpTimer) {
      clearTimeout(this.bumpTimer);
    }
    this.bumpTimer = setTimeout(() => this.bumping.set(false), 450);
  }
}
