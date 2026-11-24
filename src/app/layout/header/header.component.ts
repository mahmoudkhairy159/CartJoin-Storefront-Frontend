import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { DOCUMENT } from '@angular/common';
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

import { SessionStore } from '@core/auth/session.store';
import { I18nService } from '@core/i18n/i18n.service';
import { ThemeService } from '@core/preferences/theme.service';
import { CartStore } from '@core/state/cart.store';
import { StorefrontSettingsStore, menuItems } from '@core/state/storefront-settings.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { NavigationMenuItem } from '@domain/models/storefront.model';
import { storefrontPath } from '@features/cms/cms-paths';
import { CmsMenuComponent } from '../cms-menu/cms-menu.component';
import { CartBumpDirective } from '@shared/effects/cart-bump.directive';
import { PaletteService } from '../palette/palette.service';
import { IconComponent } from '@shared/icons';
import { LanguageSwitchComponent } from '@shared/components/language-switch/language-switch.component';

function includesBrandsLink(items: readonly NavigationMenuItem[], origin: string): boolean {
  return items.some((item) => {
    const url = storefrontPath(item.href === undefined ? item.url : item.href, origin);
    const isBrands = url && /^\/brands\/?$/u.test(url.pathname) && !url.hash &&
      [...url.searchParams.keys()].every((key) => key === 'lang');
    return !!isBrands || includesBrandsLink(item.children ?? [], origin);
  });
}

/** Storefront navigation, tenant logo, search, account, language, theme and cart. */
@Component({
  selector: 'app-header',
  imports: [AppImageComponent, RouterLink, RouterLinkActive, TranslatePipe, IconComponent, CartBumpDirective, CmsMenuComponent, LanguageSwitchComponent],
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'closeMenus()',
  },
  template: `
    <header class="site" [class.menu-open]="mobileOpen() || previewLocation() === 'mobile'">
      <div class="wrap nav">
        <nav id="storefront-navigation" class="left" [attr.aria-label]="'nav.shop' | translate">
          <a
            class="nav-link"
            routerLink="/shop"
            routerLinkActive="active"
            (mouseenter)="openMega()"
            (focus)="openMega()"
          >
            {{ 'nav.shop' | translate }}
          </a>
          <a
            class="nav-link"
            [class.mobile-brands-duplicate]="mobileHasBrands()"
            routerLink="/brands"
            routerLinkActive="active"
            (mouseenter)="closeMega()"
            >{{ 'nav.brands' | translate }}</a
          >
          <a
            class="nav-link"
            routerLink="/vendor"
            routerLinkActive="active"
            (mouseenter)="closeMega()"
            >{{ 'nav.vendors' | translate }}</a
          >
          @if (flashSalesAvailable()) {
            <a class="nav-link flash" routerLink="/flash" routerLinkActive="active" (mouseenter)="closeMega()">
              {{ 'nav.flash' | translate }}
            </a>
          }
          <a
            class="nav-link"
            routerLink="/journal"
            routerLinkActive="active"
            (mouseenter)="closeMega()"
            >{{ 'nav.journal' | translate }}</a
          >
          @if (mobileItems().length) {
            <app-cms-menu class="mobile-cms" [items]="mobileItems()" (activated)="mobileOpen.set(false)" />
          }
        </nav>

        @let storeName = siteName() || ('app.name' | translate);
        <a class="logo" routerLink="/" [attr.aria-label]="storeName">
          @if (logoUrl(); as url) {
            <img appImage [appImagePriority]="true" [appImagePlaceholder]="true" [src]="url" alt="" />
          }
          @if (!logoUrl() || siteName()) {
            <bdi>{{ storeName }}</bdi>
          }
        </a>

        <app-language-switch class="mobile-lang" />
        <a
          class="icon-btn mobile-cart"
          routerLink="/cart"
          [appCartBump]="cart.bumpVersion()"
          [attr.aria-label]="('nav.cart' | translate) + ': ' + cart.count()"
          ><app-icon name="shopping-bag" /><span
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
          <app-icon [name]="mobileOpen() ? 'x' : 'menu'" />
        </button>
        <div class="right" id="storefront-tools">
          <button
            type="button"
            class="search"
            (click)="palette.open()"
            [attr.aria-label]="'header.openSearch' | translate"
          >
            <app-icon name="search" />
            <span class="ph">{{ 'nav.search' | translate }}</span>
            <kbd>{{ searchKbd }}</kbd>
          </button>
          <app-language-switch class="desk-lang" />
          <button
            type="button"
            class="icon-btn tool"
            (click)="theme.toggle()"
            [attr.title]="'header.toggleTheme' | translate"
          >
            <app-icon [name]="theme.theme() === 'noir' ? 'sun' : 'moon'" />
            <span class="tool-label">{{
              (theme.theme() === 'noir' ? 'header.themeLight' : 'header.themeDark') | translate
            }}</span>
          </button>
          <a
            class="icon-btn"
            routerLink="/account/wishlist"
            [attr.aria-label]="'nav.wishlist' | translate"
          >
            <app-icon name="heart" />
            <span class="tool-label">{{ 'nav.wishlist' | translate }}</span>
            @if (wishlist.count(); as n) {
              <span class="count">{{ n }}</span>
            }
          </a>
          <a
            class="icon-btn"
            [routerLink]="accountLink()"
            [attr.aria-label]="'nav.account' | translate"
          >
            <app-icon name="user-round" />
            <span class="tool-label">{{ 'nav.account' | translate }}</span>
          </a>
          <a
            class="icon-btn cart-tool"
            routerLink="/cart"
            [appCartBump]="cart.bumpVersion()"
            #cartAnchor
            data-cart-anchor
            [attr.aria-label]="('nav.cart' | translate) + ': ' + cart.count()"
          >
            <app-icon name="shopping-bag" />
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
              @if (flashSalesAvailable()) {
                <a routerLink="/flash" (click)="closeMega()">{{ 'header.mega.flash' | translate }}</a>
              }
              <a routerLink="/branches" (click)="closeMega()">{{
                'header.mega.branches' | translate
              }}</a>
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
      border-block-end: 1px solid var(--hairline);
    }
    .nav {
      display: flex;
      align-items: center;
      gap: var(--cj-space-6);
      min-height: 72px;
      position: relative;
    }
    .logo {
      order: 1;
      display: flex;
      align-items: center;
      gap: var(--cj-space-2);
      min-height: var(--cj-size-touch);
      font: 600 var(--cj-text-xl) / 1.2 var(--font-body);
      color: var(--ink);
      white-space: nowrap;
      min-width: 0;
      bdi {
        max-width: min(40vw, 240px);
        overflow: hidden;
        text-overflow: ellipsis;
      }
      img {
        block-size: 32px;
        inline-size: clamp(48px, 10vw, 120px);
        object-fit: contain;
      }
    }
    .left {
      order: 2;
      display: flex;
      align-items: center;
      gap: var(--cj-space-5);
    }
    .right {
      order: 3;
      margin-inline-start: auto;
      display: flex;
      align-items: center;
      gap: var(--cj-space-1);
    }
    .nav-link {
      display: inline-flex;
      align-items: center;
      min-height: var(--cj-size-touch);
      font-size: var(--cj-text-md);
      font-weight: 500;
      color: var(--text);
      white-space: nowrap;
      text-decoration: underline;
      text-decoration-color: transparent;
      text-underline-offset: 8px;
      text-decoration-thickness: 2px;
      transition:
        color var(--dur-fast) var(--ease),
        text-decoration-color var(--dur-fast) var(--ease);
      &:hover {
        color: var(--ink);
      }
      &.active {
        color: var(--ink);
        text-decoration-color: var(--accent);
      }
      &.flash {
        color: var(--accent-text);
      }
    }
    .search {
      display: flex;
      align-items: center;
      gap: var(--cj-space-2);
      min-height: var(--cj-size-touch);
      width: 180px;
      padding: 0 var(--cj-space-3);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--surface);
      color: var(--muted);
      font-size: var(--cj-text-md);
      transition: border-color var(--dur-fast) var(--ease);
      .ph {
        flex: 1;
        text-align: start;
      }
      kbd {
        font: 500 var(--cj-text-xs) var(--font-body);
        padding: 2px var(--cj-space-1);
        border: 1px solid var(--hairline);
        border-radius: var(--radius-xs);
      }
      &:hover {
        border-color: var(--control);
      }
    }
    .icon-btn {
      border-color: transparent;
    }
    /* Tool labels: read by screen readers everywhere, shown in the mobile menu. */
    .tool-label {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      padding: 0;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
      border: 0;
    }
    .mega {
      position: absolute;
      inset-block-start: 100%;
      inset-inline: 0;
      visibility: hidden;
      opacity: 0;
      transform: translateY(-4px);
      pointer-events: none;
      background: var(--elevated, var(--surface));
      border: 1px solid var(--hairline);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-2);
      transition:
        opacity var(--dur-base) var(--ease),
        transform var(--dur-base) var(--ease),
        visibility var(--dur-base);
      z-index: 5;
      &.open {
        visibility: visible;
        opacity: 1;
        transform: none;
        pointer-events: auto;
      }
      .inner {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 240px));
        gap: var(--cj-space-8);
        padding: var(--cj-space-6) var(--cj-space-8);
      }
      h5 {
        font-size: var(--cj-text-sm);
        font-weight: 500;
        color: var(--muted);
        margin-block-end: var(--cj-space-2);
      }
      a {
        display: flex;
        align-items: center;
        min-height: var(--cj-size-touch);
        font-size: var(--cj-text-md);
        color: var(--ink);
        &:hover {
          color: var(--accent-text);
        }
      }
    }
    .menu-toggle,
    .mobile-cart,
    .mobile-lang,
    .mobile-cms {
      display: none;
    }
    .desk-lang {
      margin-inline: var(--cj-space-1);
    }
    @media (max-width: 1279.98px) {
      .search {
        width: var(--cj-size-touch);
        padding: 0;
        justify-content: center;
        .ph,
        kbd {
          display: none;
        }
      }
      .nav {
        gap: var(--cj-space-4);
      }
      .left {
        gap: var(--cj-space-4);
      }
    }
    @media (max-width: 959.98px) {
      .nav {
        flex-wrap: wrap;
        gap: var(--cj-space-2);
        min-height: 64px;
        padding-block: var(--cj-space-2);
      }
      .logo {
        margin-inline-end: auto;
      }
      .mobile-lang {
        display: inline-flex;
        order: 2;
      }
      .mobile-cart {
        display: inline-flex;
        order: 2;
      }
      .menu-toggle {
        display: inline-flex;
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
        border-block-start: 1px solid var(--hairline);
        padding-block: var(--cj-space-2);
      }
      .menu-open .mobile-brands-duplicate {
        display: none;
      }
      .menu-open .mobile-cms {
        display: block;
        border-block-start: 1px solid var(--line);
        margin-block-start: var(--cj-space-2);
        padding-block-start: var(--cj-space-2);
      }
      .menu-open .right {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        order: 5;
        flex-basis: 100%;
        margin: 0;
        padding-block: var(--cj-space-2) var(--cj-space-3);
        gap: var(--cj-space-2);
        border-block-start: 1px solid var(--hairline);
      }
      .menu-open .right .search {
        grid-column: 1 / -1;
        width: 100%;
        padding: 0 var(--cj-space-3);
        justify-content: start;
        .ph {
          display: block;
        }
      }
      .menu-open .right .icon-btn {
        justify-content: start;
        gap: var(--cj-space-2);
        padding-inline: var(--cj-space-3);
        border-color: var(--hairline);
      }
      .menu-open .cart-tool,
      .menu-open .desk-lang {
        display: none;
      }
      .menu-open .tool-label {
        position: static;
        width: auto;
        height: auto;
        margin: 0;
        overflow: visible;
        clip: auto;
        font-size: var(--cj-text-md);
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
  private readonly origin = inject(DOCUMENT).location.origin;

  readonly mobileOpen = signal(false);
  readonly toggle = (value: boolean): boolean => !value;
  readonly megaOpen = signal(false);
  readonly logoUrl = this.settings.logoUrl;
  readonly flashSalesAvailable = this.settings.flashSalesAvailable;
  readonly siteName = this.settings.siteName;
  readonly customName = computed(() => this.settings.design()?.site_name);
  readonly accountLink = computed(() =>
    this.session.isAuthenticated() ? '/account' : '/auth/sign-in',
  );
  readonly previewLocation = this.settings.cmsPreviewLocation;
  readonly menuItems = computed(() => menuItems(this.settings.headerMenu()));
  readonly mobileItems = computed(() => menuItems(this.settings.mobileMenu()));
  readonly mobileHasBrands = computed(() => includesBrandsLink(this.mobileItems(), this.origin));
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
