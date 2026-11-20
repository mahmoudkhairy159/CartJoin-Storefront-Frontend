import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Heart, LucideAngularModule } from 'lucide-angular';

import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { gradientFor, photoUrl } from '@core/placeholders';
import { BuyerPriceService } from '@core/state/buyer-price.service';
import { CartStore } from '@core/state/cart.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { Product } from '@domain/models/catalog.model';
import { defaultVariant, isVariantAvailable, savePercent } from '@features/catalog-common/product-view';
import { provideLucideIcons } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { GuestSheetService } from '../guest-sheet/guest-sheet.service';
import { PhotoComponent } from '../photo/photo.component';

/** A real product, its maker and its price, with quick cart and wishlist actions. */
@Component({
  selector: 'app-product-card',
  imports: [RouterLink, TranslatePipe, MoneyPipe, PhotoComponent, LucideAngularModule],
  providers: [provideLucideIcons({ Heart })],
  template: `
    <article class="card" [class.dark]="dark()">
      <div class="ph">
        <a class="product-link" [routerLink]="['/product', product().slug]" [queryParams]="displayedVariant()">
          <app-photo
            [src]="image()"
            [hoverSrc]="hoverImage()"
            [gradient]="gradient()"
            [seed]="product().id"
            ratio="3/4"
            [alt]="product().name"
          />
        </a>
        <div class="top">
          @if (isSale()) {
            <span class="stamp sale">{{ 'card.sale' | translate }}</span>
          }
        </div>
        <button
          type="button"
          class="wish"
          [class.on]="saved()"
          [disabled]="!!wishlistAddRestriction()"
          [attr.title]="wishlistAddRestriction() ? (wishlistAddRestriction()! | translate) : null"
          [attr.aria-pressed]="saved()"
          [attr.aria-label]="(wishlistAddRestriction() ?? 'nav.wishlist') | translate"
          (click)="toggleWish($event)"
        >
          <lucide-icon name="heart" [style.fill]="saved() ? 'currentColor' : 'none'" />
        </button>
        <button
          type="button"
          class="btn sm quick"
          [disabled]="!canQuickAdd() || adding() || purchasesPaused()"
          [attr.aria-busy]="adding()"
          (click)="quickAdd($event)"
        >
          {{ (purchasesPaused() ? 'purchaseAvailability.short' : adding() ? 'product.adding' : 'product.addToCart') | translate }}
        </button>
      </div>
      <a class="meta" [routerLink]="['/product', product().slug]" [queryParams]="displayedVariant()">
        <div class="txt">
          <h3>
            <bdi>{{ product().name }}</bdi>
          </h3>
          @if (product().vendor?.name; as vendor) {
            <div class="by">
              {{ 'card.makerPrefix' | translate }} <bdi>{{ vendor }}</bdi>
            </div>
          }
        </div>
        <div class="side">
          @if (price(); as p) {
            <span class="price">{{ p | money:priceCurrency() }}</span>
            @if (!buyerQuote()) {
              <small class="muted">{{ 'buyerPrices.catalogFrom' | translate }}</small>
            } @else if (buyerQuote()?.display_currency) {
              <small class="muted">{{ 'buyerPrices.estimate' | translate }}</small>
            }
          }
          @if (compare(); as c) {
            <div class="strike">{{ c | money:priceCurrency() }}</div>
          }
        </div>
      </a>
    </article>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      height: 100%;
    }
    .card {
      display: flex;
      flex-direction: column;
      height: 100%;
      gap: 16px;
    }
    .ph {
      position: relative;
      aspect-ratio: 3/4;
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--paper-2);
    }
    .product-link {
      position: absolute;
      inset: 0;
    }
    app-photo {
      position: absolute;
      inset: 0;
    }
    .top {
      position: absolute;
      inset-block-start: 12px;
      inset-inline-start: 12px;
    }
    .stamp {
      background: var(--paper);
      color: var(--ink);
      border: 1px solid var(--line);
    }
    .wish {
      position: absolute;
      inset-block-start: 12px;
      inset-inline-end: 12px;
      width: 44px;
      height: 44px;
      border-radius: var(--radius-sm);
      background: var(--paper);
      color: var(--ink-2);
      display: grid;
      place-items: center;
      border: 1px solid var(--line);
      &:hover,
      &.on {
        color: var(--ink);
        background: var(--paper-3);
      }
      &:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
    }
    .quick {
      position: absolute;
      inset-inline: 12px;
      inset-block-end: 12px;
      opacity: 0;
      transition: opacity 160ms var(--ease);
    }
    .card:hover .quick,
    .card:focus-within .quick {
      opacity: 1;
    }
    .meta {
      display: flex;
      flex-direction: column;
      gap: 8px;
      h3 {
        font: 500 16px/1.4 var(--font-body);
        overflow-wrap: anywhere;
      }
      .by {
        font-family: var(--font-accent);
        font-size: 14px;
        line-height: 1.6;
        color: var(--ink-2);
        margin-block-start: 4px;
      }
    }
    .side {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 8px;
    }
    .price {
      font-size: 16px;
      color: var(--ink);
    }
    .strike {
      font-size: 14px;
    }
    @media (hover: none) {
      .quick {
        opacity: 1;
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
  readonly purchasesPaused = this.cart.purchasesPaused;
  private readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);
  private readonly guestSheet = inject(GuestSheetService);
  private readonly destroyRef = inject(DestroyRef);

  readonly adding = signal(false);

  readonly firstVariant = computed(() => defaultVariant(this.product()));
  readonly canQuickAdd = computed(() => isVariantAvailable(this.firstVariant()));
  readonly buyerQuote = inject(BuyerPriceService).watch(computed(() => this.firstVariant()?.id), { batch: true });
  readonly displayedVariant = computed(() => {
    const quote = this.buyerQuote();
    return quote ? { variant: quote.variant_id } : null;
  });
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
  readonly price = computed(() => {
    const quote = this.buyerQuote();
    return quote?.display_unit_amount ?? quote?.payable_unit_amount ?? this.product().price_range?.min ?? this.firstVariant()?.price ?? null;
  });
  readonly priceCurrency = computed(() => {
    const quote = this.buyerQuote();
    return quote?.display_currency ?? quote?.payable_currency ?? this.product().currency;
  });
  readonly compare = computed(() => {
    const compare = this.firstVariant()?.compare_at_price ?? null;
    const price = this.price();
    if (!price || this.priceCurrency() !== this.product().currency) return null;
    if (!this.buyerQuote() && this.firstVariant()?.price !== price) return null;
    return savePercent(price, compare) ? compare : null;
  });
  readonly isSale = computed(() => this.buyerQuote()?.flash_applied || this.compare() !== null);
  readonly rating = computed(() => {
    const p = this.product();
    const value = p.rating_summary?.avg_rating ?? p.avg_rating ?? 0;
    return value > 0 ? Math.round(value * 10) / 10 : null;
  });
  readonly reviewCount = computed(
    () => this.product().rating_summary?.review_count ?? this.product().review_count ?? 0,
  );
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
  readonly wishlistAddRestriction = computed(() =>
    this.saved() ? null : this.wishlist.addMessageKey(),
  );

  starsFor(rating: number): string {
    return '★'.repeat(Math.min(5, Math.max(1, Math.round(rating))));
  }

  toggleWish(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    const variant = this.firstVariant();
    if (!variant || this.adding()) {
      return;
    }
    if (!this.session.isAuthenticated()) {
      this.guestSheet.show('wishlist');
      return;
    }
    this.wishlist.toggle(variant.id);
  }

  quickAdd(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const variant = this.firstVariant();
    if (!variant || !this.canQuickAdd() || this.adding()) {
      return;
    }
    this.adding.set(true);
    this.cart
      .add(variant.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.adding.set(false);
          this.toast.show('product.added', { tone: 'success' });
        },
        error: () => this.adding.set(false),
      });
  }
}
