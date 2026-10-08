import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Heart, House, LucideAngularModule, Search, ShoppingBag, UserRound } from 'lucide-angular';

import { SessionStore } from '@core/auth/session.store';
import { CartStore } from '@core/state/cart.store';
import { provideLucideIcons } from '@shared/icons';

/** `<app-tabbar>` — mobile bottom bar (≤860px): Home, Shop, Cart, Saved, Me. */
@Component({
  selector: 'app-tabbar',
  imports: [RouterLink, RouterLinkActive, TranslatePipe, LucideAngularModule],
  providers: [provideLucideIcons({ House, Search, ShoppingBag, Heart, UserRound })],
  template: `
    <nav class="tabbar">
      <a routerLink="/" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }">
        <b><lucide-icon name="house" /></b>{{ 'nav.home' | translate }}
      </a>
      <a routerLink="/shop" routerLinkActive="on">
        <b><lucide-icon name="search" /></b>{{ 'nav.shop' | translate }}
      </a>
      <a routerLink="/cart" routerLinkActive="on">
        <b><lucide-icon name="shopping-bag" /></b>{{ 'nav.cart' | translate }}
        @if (cart.count(); as n) {
          <span class="count">{{ n }}</span>
        }
      </a>
      <a routerLink="/account/wishlist" routerLinkActive="on">
        <b><lucide-icon name="heart" /></b>{{ 'nav.saved' | translate }}
      </a>
      <a [routerLink]="accountLink()" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }">
        <b><lucide-icon name="user-round" /></b>{{ 'nav.me' | translate }}
      </a>
    </nav>
  `,
  styles: `
    .tabbar {
      display: none;
      position: fixed;
      inset-inline: 0;
      bottom: 0;
      z-index: 65;
      background: color-mix(in srgb, var(--paper) 94%, transparent);
      backdrop-filter: blur(14px);
      border-top: 1px solid var(--line);
      grid-template-columns: repeat(5, 1fr);
      padding: 8px 0 max(8px, env(safe-area-inset-bottom));

      a {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 3px;
        font-size: 10px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--ink-3);
        position: relative;

        b {
          font-size: 20px;
          font-weight: 400;
          display: grid;
          place-items: center;
          height: 24px;
        }

        &.on {
          color: var(--ink);

          &::before {
            content: '';
            position: absolute;
            top: -9px;
            width: 24px;
            height: 2px;
            background: var(--accent);
          }
        }
      }

      .count {
        position: absolute;
        top: -4px;
        inset-inline-end: calc(50% - 20px);
        min-width: 16px;
        height: 16px;
        border-radius: 8px;
        background: var(--accent);
        color: var(--accent-ink);
        font-size: 9px;
        font-weight: 800;
        display: grid;
        place-items: center;
        padding: 0 4px;
      }
    }

    @media (max-width: 860px) {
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

  readonly accountLink = computed(() => (this.session.isAuthenticated() ? '/account' : '/auth/sign-in'));
}
