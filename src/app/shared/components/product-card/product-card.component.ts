import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Heart, LucideAngularModule } from 'lucide-angular';

import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { gradientFor, photoUrl } from '@core/placeholders';
import { CartStore } from '@core/state/cart.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { Product, ProductVariant } from '@domain/models/catalog.model';
import { CartFxService } from '@shared/effects/cart-fx.service';
import { RevealDirective } from '@shared/effects/reveal.directive';
import { provideLucideIcons } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { GuestSheetService } from '../guest-sheet/guest-sheet.service';
import { PhotoComponent } from '../photo/photo.component';

/**
 * `<app-product-card [product] [rank] [dark]>` — the prototype's `.card`:
 * 3/4 photo with second-image crossfade and shine sweep, stamp badges
 * (Featured / Sale), wishlist heart, quick "Add to cart" (guests get the
 * sign-in sheet), name, vendor, price + strike compare, colour swatches and
 * hover-revealed rating. Links to `/product/:slug`.
 */
@Component({
  selector: 'app-product-card',
  imports: [RouterLink, TranslatePipe, MoneyPipe, PhotoComponent, RevealDirective, LucideAngularModule],
  providers: [provideLucideIcons({ Heart })],
  template: `
    <article class="card" [class.dark]="dark()" appReveal [revealDelay]="(rank() % 8) * 70">
      <div class="ph">
        <app-photo [src]="image()" [hoverSrc]="hoverImage()" [gradient]="gradient()" [seed]="product().id" ratio="3/4" />
        <div class="top">
          @if (isSale()) {
            <span class="stamp sale">{{ 'card.sale' | translate }}</span>
          }
          @if (product().is_featured) {
            <span class="stamp featured">{{ 'card.featured' | translate }}</span>
          }
        </div>
        <button
          type="button"
          class="wish"
          [class.on]="saved()"
          [attr.aria-pressed]="saved()"
          [attr.aria-label]="'nav.wishlist' | translate"
          (click)="toggleWish($event)"
        >
          <lucide-icon name="heart" [style.fill]="saved() ? 'currentColor' : 'none'" />
        </button>
        <button
          type="button"
          class="btn sm quick"
          [class.accent]="dark()"
          [disabled]="!firstVariant() || adding()"
          (click)="quickAdd($event)"
        >
          {{ 'product.addToCart' | translate }}
        </button>
      </div>
      <a class="meta" [routerLink]="['/product', product().slug]">
        <div class="txt">
          <h3>{{ product().name }}</h3>
          @if (product().vendor?.name; as vendor) {
            <div class="by">{{ 'card.by' | translate: { vendor: vendor } }}</div>
          }
          @if (rating(); as r) {
            <div class="stars" aria-hidden="true">
              {{ starsFor(r) }}<small>{{ r }} ({{ reviewCount() }})</small>
            </div>
          }
        </div>
        <div class="side">
          @if (price(); as p) {
            <span class="price">{{ p | money }}</span>
          }
          @if (compare(); as c) {
            <div class="strike">{{ c | money }}</div>
          }
          @if (swatches().length) {
            <div class="swatches" aria-hidden="true">
              @for (hex of swatches(); track hex) {
                <i [style.background]="hex"></i>
              }
            </div>
          }
        </div>
      </a>
    </article>
  `,
  styles: `
    :host {
      display: block;
    }

    .card {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 12px;
      transition: 0.3s var(--ease);
    }

    .ph {
      position: relative;
      aspect-ratio: 3/4;
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--paper-2);
      isolation: isolate;
      clip-path: inset(0 0 0 0 round var(--radius-md));
      transition: clip-path 1.2s var(--ease);

      app-photo {
        position: absolute;
        inset: 0;
        transition: transform 1s var(--ease);
      }

      /* shine sweep on hover */
      &::before {
        content: '';
        position: absolute;
        inset: 0;
        z-index: 2;
        background: linear-gradient(115deg, transparent 30%, color-mix(in srgb, var(--ink) 18%, transparent) 50%, transparent 70%);
        transform: translateX(-120%);
        transition: transform 1.1s var(--ease);
        pointer-events: none;
      }
    }

    /* scroll clip-reveal on imagery (the card carries .io/.in via appReveal) */
    .card.io:not(.in) .ph {
      clip-path: inset(0 0 100% 0 round var(--radius-md));
    }

    .card:hover .ph app-photo {
      transform: scale(1.05);
    }

    .card:hover .ph::before {
      transform: translateX(120%);
    }

    .top {
      position: absolute;
      top: 12px;
      inset-inline-start: 12px;
      display: flex;
      gap: 6px;
      z-index: 3;

      .stamp {
        background: var(--paper);
        color: var(--ink);
      }

      .sale {
        color: var(--accent);
      }

      .featured {
        color: var(--accent-2);
      }
    }

    .wish {
      position: absolute;
      top: 10px;
      inset-inline-end: 10px;
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: var(--paper);
      color: var(--ink);
      display: grid;
      place-items: center;
      opacity: 0;
      transform: translateY(-6px);
      transition: 0.25s var(--ease);
      z-index: 3;

      &.on {
        color: var(--accent);
        opacity: 1;
        transform: none;
      }
    }

    .card:hover .wish,
    .wish:focus-visible {
      opacity: 1;
      transform: none;
    }

    .quick {
      position: absolute;
      inset-inline: 12px;
      bottom: 12px;
      transform: translateY(120%);
      transition: 0.35s var(--ease);
      z-index: 3;
    }

    .card:hover .quick,
    .quick:focus-visible {
      transform: none;
    }

    .meta {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      align-items: start;

      h3 {
        font-size: 16px;
        font-weight: 600;
        line-height: 1.3;
      }

      .by {
        font-size: 12px;
        color: var(--ink-3);
        margin-top: 2px;
      }
    }

    .side {
      text-align: end;
      flex: none;
    }

    .price {
      font-size: 18px;
      white-space: nowrap;
    }

    .strike {
      font-size: 13px;
    }

    .stars {
      margin-top: 6px;
      color: var(--accent);
      font-size: 12px;
      letter-spacing: 0.1em;
      opacity: 0;
      transform: translateY(4px);
      transition: 0.4s var(--ease);

      small {
        color: var(--ink-3);
        letter-spacing: 0;
        margin-inline-start: 6px;
      }
    }

    .card:hover .stars {
      opacity: 1;
      transform: none;
    }

    .swatches {
      display: flex;
      gap: 5px;
      justify-content: flex-end;
      margin-top: 8px;

      i {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        border: 1px solid var(--line);
        display: block;
      }
    }

    .card.dark {
      color: var(--paper);

      .meta .by {
        color: color-mix(in srgb, var(--paper) 55%, transparent);
      }

      .strike {
        color: color-mix(in srgb, var(--paper) 55%, transparent);
      }
    }

    @media (hover: none) {
      .wish,
      .stars {
        opacity: 1;
        transform: none;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .card.io:not(.in) .ph {
        clip-path: inset(0 0 0 0 round var(--radius-md));
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductCardComponent {
  readonly product = input.required<Product>();
  /** Position in its grid — drives the reveal stagger (`(rank % 8) * 70ms`). */
  readonly rank = input(0);
  /** On dark surfaces (flash strip) the quick button turns accent. */
  readonly dark = input(false);

  private readonly wishlist = inject(WishlistStore);
  private readonly cart = inject(CartStore);
  private readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);
  private readonly guestSheet = inject(GuestSheetService);
  private readonly cartFx = inject(CartFxService);
  private readonly destroyRef = inject(DestroyRef);

  readonly adding = signal(false);

  readonly firstVariant = computed<ProductVariant | null>(() => this.product().variants?.[0] ?? null);
  readonly image = computed(() => {
    const p = this.product();
    const primary = p.images?.find((img) => img.is_primary) ?? p.images?.[0];
    return photoUrl(primary?.url ?? p.image_url, 'products', p.id);
  });
  readonly hoverImage = computed(() => {
    const p = this.product();
    const images = p.images ?? [];
    const primary = images.find((img) => img.is_primary) ?? images[0];
    const second = images.find((img) => img !== primary);
    return second?.url ?? this.firstVariant()?.image_url ?? null;
  });
  readonly gradient = computed(() => gradientFor(this.product().id));
  readonly price = computed(() => this.product().price_range?.min ?? this.firstVariant()?.price ?? null);
  readonly compare = computed(() => {
    const compare = this.firstVariant()?.compare_at_price ?? null;
    return compare && compare !== this.price() ? compare : null;
  });
  readonly isSale = computed(() => this.compare() !== null);
  readonly rating = computed(() => {
    const p = this.product();
    const value = p.rating_summary?.avg_rating ?? p.avg_rating ?? 0;
    return value > 0 ? Math.round(value * 10) / 10 : null;
  });
  readonly reviewCount = computed(() => this.product().rating_summary?.review_count ?? this.product().review_count ?? 0);
  readonly swatches = computed(() => {
    const seen = new Set<string>();
    for (const variant of this.product().variants ?? []) {
      for (const attr of variant.attribute_values ?? []) {
        if (attr.color_hex) {
          seen.add(attr.color_hex);
        }
      }
    }
    return [...seen].slice(0, 4);
  });
  readonly saved = computed(() => this.wishlist.has(this.firstVariant()?.id));

  starsFor(rating: number): string {
    return '★'.repeat(Math.min(5, Math.max(1, Math.round(rating))));
  }

  toggleWish(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    const variant = this.firstVariant();
    if (!variant) {
      return;
    }
    if (!this.session.isAuthenticated()) {
      this.guestSheet.show();
      return;
    }
    this.wishlist.toggle(variant.id);
  }

  quickAdd(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const variant = this.firstVariant();
    if (!variant) {
      return;
    }
    if (!this.session.isAuthenticated()) {
      this.guestSheet.show();
      return;
    }
    this.adding.set(true);
    this.cart
      .add(variant.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.adding.set(false);
          this.cartFx.fly(event);
          this.toast.show('product.added', { tone: 'success' });
        },
        error: () => this.adding.set(false),
      });
  }
}
