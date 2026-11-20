import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { SessionStore } from '@core/auth/session.store';
import { CartStore } from '@core/state/cart.store';
import { CartBumpDirective } from '@shared/effects/cart-bump.directive';
import { IconComponent } from '@shared/icons';

/** `<app-tabbar>` - mobile shopping navigation below 768px. */
@Component({
  selector: 'app-tabbar',
  imports: [RouterLink, RouterLinkActive, TranslatePipe, IconComponent, CartBumpDirective],
  template: `
    <nav class="tabbar">
      <a
        routerLink="/"
        routerLinkActive="on"
        ariaCurrentWhenActive="page"
        [routerLinkActiveOptions]="{ exact: true }"
      >
        <span class="icon"><app-icon name="house" /></span>{{ 'nav.home' | translate }}
      </a>
      <a routerLink="/shop" routerLinkActive="on" ariaCurrentWhenActive="page">
        <span class="icon"><app-icon name="search" /></span>{{ 'nav.shop' | translate }}
      </a>
      <a routerLink="/account/wishlist" routerLinkActive="on" ariaCurrentWhenActive="page">
        <span class="icon"><app-icon name="heart" /></span>{{ 'nav.saved' | translate }}
      </a>
      <a
        routerLink="/cart"
        routerLinkActive="on"
        ariaCurrentWhenActive="page"
        [appCartBump]="cart.bumpVersion()"
        [attr.aria-label]="('nav.cart' | translate) + ': ' + cart.count()"
      >
        <span class="icon">
          <app-icon name="shopping-bag" />
          @if (cart.count(); as n) {
            <span class="count">{{ n }}</span>
          }</span
        >{{ 'nav.cart' | translate }}
      </a>
      <a
        [routerLink]="accountLink()"
        routerLinkActive="on"
        ariaCurrentWhenActive="page"
        [routerLinkActiveOptions]="{ exact: true }"
      >
        <span class="icon"><app-icon name="user-round" /></span>{{ 'nav.me' | translate }}
      </a>
    </nav>
  `,
  styles: `
    .tabbar {
      display: none;
      position: fixed;
      inset-inline: 0;
      inset-block-end: 0;
      z-index: 65;
      background: var(--surface);
      border-block-start: 1px solid var(--hairline);
      grid-template-columns: repeat(5, minmax(0, 1fr));
      block-size: calc(56px + env(safe-area-inset-bottom, 0px));
      padding-block-end: env(safe-area-inset-bottom, 0px);

      a {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        min-block-size: 44px;
        min-inline-size: 0;
        font-size: var(--cj-text-xs);
        line-height: 16px;
        font-weight: 400;
        letter-spacing: 0;
        color: var(--muted);
        position: relative;
        transition:
          color var(--dur-fast) var(--ease),
          background-color var(--dur-fast) var(--ease);

        &:hover {
          background: var(--sunken);
        }

        &:focus-visible {
          outline-offset: -4px;
        }

        &.on {
          color: var(--ink);

          &::before {
            content: '';
            position: absolute;
            inset-block-start: 0;
            inset-inline: 0;
            margin-inline: auto;
            inline-size: 24px;
            block-size: 2px;
            background: var(--accent);
          }
        }
      }

      .icon {
        display: flex;
        align-items: center;
        gap: 4px;
        block-size: 20px;
        font-size: var(--cj-text-xl);
        line-height: 1;
      }

      app-icon {
        display: flex;
        inline-size: 20px;
        block-size: 20px;
      }

      app-icon {
        inline-size: 20px;
        block-size: 20px;
      }

      .count {
        font-size: var(--cj-text-xs);
        line-height: 16px;
        font-variant-numeric: tabular-nums;
      }
    }

    @media (max-width: 767.98px) {
      .tabbar {
        display: grid;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TabbarComponent {
  readonly cart = inject(CartStore);
  private readonly session = inject(SessionStore);

  readonly accountLink = computed(() =>
    this.session.isAuthenticated() ? '/account' : '/auth/sign-in',
  );
}
