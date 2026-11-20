import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
  Heart,
  LucideAngularModule,
  Menu,
  Moon,
  Search,
  ShoppingBag,
  Sun,
  UserRound,
  X,
  Languages,
} from 'lucide-angular';

import { SessionStore } from '@core/auth/session.store';
import { I18nService } from '@core/i18n/i18n.service';
import { ThemeService } from '@core/preferences/theme.service';
import { CartStore } from '@core/state/cart.store';
import { StorefrontSettingsStore, menuItems } from '@core/state/storefront-settings.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { CmsMenuComponent } from '../cms-menu/cms-menu.component';
import { provideLucideIcons } from '@shared/icons';
import { CartBumpDirective } from '@shared/effects/cart-bump.directive';
import { PaletteService } from '../palette/palette.service';

/** Storefront navigation, tenant logo, search, account, language, theme and cart. */
@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive, TranslatePipe, LucideAngularModule, CartBumpDirective, CmsMenuComponent],
  providers: [
    provideLucideIcons({ Search, Heart, UserRound, ShoppingBag, Sun, Moon, Menu, X, Languages }),
  ],
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'closeMenus()',
  },
  template: `
    <header class="site" [class.menu-open]="mobileOpen() || previewLocation() === 'mobile'">
      <div class="wrap nav">
        <nav id="storefront-navigation" class="left" [attr.aria-label]="'nav.shop' | translate">
          <a
            class="link"
            routerLink="/shop"
            routerLinkActive="active"
            (mouseenter)="openMega()"
            (focus)="openMega()"
          >
            {{ 'nav.shop' | translate }}
          </a>
          <a
            class="link"
            routerLink="/vendor"
            routerLinkActive="active"
            (mouseenter)="closeMega()"
            >{{ 'nav.vendors' | translate }}</a
          >
          <a
            class="link accent"
            routerLink="/flash"
            routerLinkActive="active"
            (mouseenter)="closeMega()"
            >{{ 'nav.flash' | translate }}</a
          >
          <a
            class="link"
            routerLink="/journal"
            routerLinkActive="active"
            (mouseenter)="closeMega()"
            >{{ 'nav.journal' | translate }}</a
          >
          @if (mobileItems().length) {
            <app-cms-menu class="mobile-cms" [items]="mobileItems()" (activated)="mobileOpen.set(false)" />
          }
        </nav>

        <a
          class="logo"
          routerLink="/"
          [attr.aria-label]="customName() || (logoUrl() ? ('app.name' | translate) : siteName())"
        >
          @if (logoUrl(); as url) {
            <img [src]="url" alt="" />
          } @else {
            <img
              class="cartjoin-mark"
              src="cartjoin-mark.svg"
              width="32"
              height="32"
              alt=""
              aria-hidden="true"
            />
          }
          @if (!logoUrl() || customName()) {
            <bdi>{{ siteName() }}</bdi>
          }
        </a>

        <a
          class="icon-btn mobile-cart"
          routerLink="/cart"
          [appCartBump]="cart.bumpVersion()"
          [attr.aria-label]="('nav.cart' | translate) + ': ' + cart.count()"
          ><lucide-icon name="shopping-bag" /><span
            class="count"
            aria-live="polite"
            aria-atomic="true"
            >{{ cart.count() }}</span
          ></a
        >
        <button
          type="button"
          class="icon-btn menu-toggle"
          (click)="mobileOpen.update(toggle)"
          [attr.aria-expanded]="mobileOpen() || previewLocation() === 'mobile'"
          aria-controls="storefront-navigation storefront-tools"
          [attr.aria-label]="'nav.menu' | translate"
        >
          <lucide-icon [name]="mobileOpen() ? 'x' : 'menu'" />
        </button>
        <div class="right" id="storefront-tools">
          <button
            type="button"
            class="search"
            (click)="palette.open()"
            [attr.aria-label]="'header.openSearch' | translate"
          >
            <lucide-icon name="search" />
            <span class="ph">{{ 'nav.search' | translate }}</span>
            <kbd>{{ searchKbd }}</kbd>
          </button>
          <button
            type="button"
            class="icon-btn lang"
            (click)="i18n.toggle()"
            [attr.aria-label]="'nav.language' | translate"
          >
            {{ i18n.language() === 'en' ? 'ع' : 'EN' }}
          </button>
          <button
            type="button"
            class="icon-btn"
            (click)="theme.toggle()"
            [attr.aria-label]="'header.toggleTheme' | translate"
          >
            <lucide-icon [name]="theme.theme() === 'noir' ? 'sun' : 'moon'" />
          </button>
          <a
            class="icon-btn"
            routerLink="/account/wishlist"
            [attr.aria-label]="'nav.wishlist' | translate"
          >
            <lucide-icon name="heart" />
            @if (wishlist.count(); as n) {
              <span class="count">{{ n }}</span>
            }
          </a>
          <a
            class="icon-btn"
            [routerLink]="accountLink()"
            [attr.aria-label]="'nav.account' | translate"
          >
            <lucide-icon name="user-round" />
          </a>
          <a
            class="icon-btn"
            routerLink="/cart"
            [appCartBump]="cart.bumpVersion()"
            #cartAnchor
            data-cart-anchor
            [attr.aria-label]="('nav.cart' | translate) + ': ' + cart.count()"
          >
            <lucide-icon name="shopping-bag" />
            <span class="count" aria-live="polite" aria-atomic="true">{{ cart.count() }}</span>
          </a>
        </div>

        <div
          class="mega"
          [class.open]="megaOpen() || previewLocation() === 'header'"
          (mouseenter)="openMega()"
          (mouseleave)="closeMega()"
        >
          <div class="inner">
            <div>
              <h5>{{ 'header.mega.departments' | translate }}</h5>
              @if (menuItems().length) {
                <app-cms-menu [items]="menuItems()" (activated)="closeMega()" />
              } @else {
                <a routerLink="/shop" (click)="closeMega()">{{ 'shop.allProducts' | translate }}</a>
                <a routerLink="/brands" (click)="closeMega()">{{ 'nav.brands' | translate }}</a>
                <a routerLink="/vendor" (click)="closeMega()">{{ 'nav.vendors' | translate }}</a>
              }
            </div>
            <div>
              <h5>{{ 'header.mega.collections' | translate }}</h5>
              <a [routerLink]="'/shop'" [queryParams]="{ sort: 'newest' }" (click)="closeMega()">{{
                'header.mega.newArrivals' | translate
              }}</a>
              <a [routerLink]="'/shop'" [queryParams]="{ sort: 'popular' }" (click)="closeMega()">{{
                'header.mega.bestsellers' | translate
              }}</a>
              <a routerLink="/brands" (click)="closeMega()">{{
                'header.mega.brandsAz' | translate
              }}</a>
              <a routerLink="/flash" class="accent" (click)="closeMega()">{{
                'header.mega.flash' | translate
              }}</a>
              <a routerLink="/branches" (click)="closeMega()">{{
                'header.mega.branches' | translate
              }}</a>
            </div>
            <div class="feature">
              <span class="eyebrow">{{ 'header.mega.pick' | translate }}</span>
              <h3 class="display">{{ 'header.mega.pickTitle' | translate }}</h3>
              <a class="btn sm ghost" routerLink="/shop" (click)="closeMega()"
                >{{ 'header.mega.explore' | translate }} <span aria-hidden="true">→</span></a
              >
            </div>
          </div>
        </div>
      </div>
    </header>
  `,
  styles: `
    :host {
      display: block;
      position: sticky;
      inset-block-start: 0;
      z-index: 50;
    }
    .site {
      background: var(--paper);
      border-block-end: 1px solid var(--line);
    }
    .nav {
      display: flex;
      align-items: center;
      gap: 24px;
      min-height: 80px;
      position: relative;
    }
    .logo {
      order: 1;
      display: flex;
      align-items: center;
      gap: 8px;
      font: 400 28px/1 var(--font-display);
      white-space: nowrap;
      min-width: 0;
      bdi {
        max-width: min(25vw, 220px);
        overflow: hidden;
        text-overflow: ellipsis;
      }
      img {
        height: 32px;
        width: auto;
        max-width: 160px;
        object-fit: contain;
      }
    }
    .left {
      order: 2;
      display: flex;
      align-items: center;
      gap: 20px;
    }
    .right {
      order: 3;
      margin-inline-start: auto;
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .link {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      font-size: 14px;
      font-weight: 400;
      color: var(--ink-2);
      white-space: nowrap;
      &:hover,
      &.active {
        color: var(--ink);
        text-decoration: underline;
        text-underline-offset: 8px;
      }
    }
    .search {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 44px;
      width: 160px;
      padding: 8px 12px;
      border: 1px solid var(--line);
      border-radius: 8px;
      color: var(--ink-2);
      font-size: 14px;
      .ph {
        flex: 1;
        text-align: start;
      }
      kbd {
        font: 400 12px var(--font-body);
      }
      &:hover {
        background: var(--paper-3);
      }
    }
    .icon-btn {
      border-color: transparent;
    }
    .mega {
      position: absolute;
      inset-block-start: 100%;
      inset-inline: var(--gutter);
      visibility: hidden;
      opacity: 0;
      pointer-events: none;
      background: var(--paper-3);
      border: 1px solid var(--line);
      border-radius: 12px;
      box-shadow: var(--shadow-2);
      transition: opacity 160ms var(--ease);
      z-index: 5;
      &.open {
        visibility: visible;
        opacity: 1;
        pointer-events: auto;
      }
      .inner {
        display: grid;
        grid-template-columns: 1fr 1fr 1.2fr;
        gap: 32px;
        padding: 32px;
      }
      h5 {
        font-size: 14px;
        font-weight: 500;
        color: var(--ink-2);
        margin-block-end: 12px;
      }
      a:not(.btn) {
        display: flex;
        align-items: center;
        min-height: 44px;
        font-size: 15px;
        &:hover {
          text-decoration: underline;
        }
      }
      .feature {
        background: var(--paper-2);
        border-radius: 12px;
        padding: 24px;
        h3 {
          font-size: 32px;
          margin-block: 12px 24px;
        }
      }
    }
    .menu-toggle,
    .mobile-cart,
    .mobile-cms {
      display: none;
    }
    @media (max-width: 1200px) {
      .search {
        width: 44px;
        padding: 0;
        justify-content: center;
        .ph,
        kbd {
          display: none;
        }
      }
      .nav {
        gap: 16px;
      }
      .left {
        gap: 16px;
      }
    }
    @media (max-width: 900px) {
      .nav {
        flex-wrap: wrap;
        gap: 8px;
        min-height: 64px;
        padding-block: 8px;
      }
      .logo {
        font-size: 24px;
        margin-inline-end: auto;
      }
      .mobile-cart {
        display: inline-flex;
        order: 2;
      }
      .menu-toggle {
        display: grid;
        order: 3;
      }
      .left,
      .right,
      .mega {
        display: none;
      }
      .menu-open .left {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        order: 4;
        flex-basis: 100%;
        gap: 0;
        border-block-start: 1px solid var(--line);
        padding-block: 12px;
      }
      .menu-open .mobile-cms {
        display: block;
        border-block-start: 1px solid var(--line);
        margin-block-start: 8px;
        padding-block-start: 8px;
      }
      .menu-open .right {
        display: flex;
        order: 5;
        flex-basis: 100%;
        flex-wrap: wrap;
        margin: 0;
        padding-block-end: 8px;
        gap: 8px;
      }
    }
    @media (width < 768px) {
      .logo {
        min-block-size: 44px;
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
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly mobileOpen = signal(false);
  readonly toggle = (value: boolean): boolean => !value;
  readonly megaOpen = signal(false);
  readonly logoUrl = this.settings.logoUrl;
  readonly siteName = this.settings.siteName;
  readonly customName = computed(() => this.settings.design()?.site_name);
  readonly accountLink = computed(() =>
    this.session.isAuthenticated() ? '/account' : '/auth/sign-in',
  );
  readonly previewLocation = this.settings.cmsPreviewLocation;
  readonly menuItems = computed(() => menuItems(this.settings.headerMenu()));
  readonly mobileItems = computed(() => menuItems(this.settings.mobileMenu()));
  /* the palette binds metaKey || ctrlKey, so the hint follows the platform */
  readonly searchKbd = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe(() => {
      this.closeMega(0);
      this.mobileOpen.set(false);
    });
  }

  closeMenus(): void {
    this.mobileOpen.set(false);
    this.closeMega(0);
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
    if (
      (this.megaOpen() || this.mobileOpen()) &&
      event.target instanceof Node &&
      !this.host.contains(event.target)
    ) {
      this.closeMenus();
    }
  }

}
