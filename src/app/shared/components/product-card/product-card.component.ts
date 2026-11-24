import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { photoUrl } from '@core/placeholders';
import { BuyerPriceService } from '@core/state/buyer-price.service';
import { CartStore } from '@core/state/cart.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { FlashSaleItem, Product } from '@domain/models/catalog.model';
import { defaultVariant, isVariantAvailable, savePercent } from '@features/catalog-common/product-view';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { GuestSheetService } from '../guest-sheet/guest-sheet.service';
import { PhotoComponent } from '../photo/photo.component';
import { IconComponent } from '@shared/icons';

type ProductCardProduct = Omit<Product, 'id'> & { id?: number };

/** A real product, its maker and its price, with quick cart and wishlist actions. */
@Component({
  selector: 'app-product-card',
  imports: [RouterLink, TranslatePipe, MoneyPipe, PhotoComponent, IconComponent],
  template: `
    <article class="pcard" [class.compact]="compact()" [class.row]="layout() === 'row'" [class.original]="appearance() === 'original'">
      <div class="media">
        <app-photo [src]="image()" [sources]="imageSources()" [sizes]="imageSizes()"
          [hoverSrc]="compact() ? null : hoverImage()" [hoverSources]="hoverSources()"
          ratio="4/5" [alt]="imageAlt() || product().name" preview="corner" />
        <a
          class="product-link"
          [routerLink]="['/product', product().slug]"
          (click)="productOpened.emit()"
          [queryParams]="displayedVariant()"
          tabindex="-1"
          aria-hidden="true"
        ></a>
        @if (isSale()) {
          <span class="stamp sale" [class.accent]="appearance() !== 'original'">{{ 'card.sale' | translate }}</span>
        }
        @if (!compact()) {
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
            <app-icon [name]="saved() ? 'heart-fill' : 'heart'" />
          </button>
          @if (flashOffer()?.requiresSignIn && canQuickAdd() && !purchasesPaused()) {
            <a class="btn sm quick" routerLink="/auth/sign-in" [queryParams]="{ returnUrl: router.url }">
              {{ 'flash.signInForOffer' | translate }}
            </a>
          } @else {
            <button
              type="button"
              class="btn sm quick"
              [disabled]="!canQuickAdd() || adding() || purchasesPaused()"
              [attr.aria-busy]="adding()"
              (click)="quickAdd($event)"
            >
              {{ quickAddLabel() | translate }}
            </button>
          }
        }
      </div>
      <a class="meta" (click)="productOpened.emit()" [routerLink]="['/product', product().slug]" [queryParams]="displayedVariant()">
        <h3 [attr.title]="product().name"><bdi>{{ product().name }}</bdi></h3>
        @if (product().vendor?.name; as vendor) {
          <span class="vendor"><bdi>{{ vendor }}</bdi></span>
        }
        @if (price(); as p) {
          <span class="price-row">
            @if (qualifierKey(); as key) {
              <small class="qualifier">{{ key | translate }}</small>
            }
            <b class="price"><bdi>{{ p | money: priceCurrency() }}</bdi></b>
            @if (compare(); as c) {
              <s class="compare"><bdi>{{ c | money: priceCurrency() }}</bdi></s>
            }
          </span>
        }
      </a>
      @if (flashOffer(); as offer) {
        @if (offer.availability === 'sold_out') {
          <small class="note">{{ 'flash.soldOut' | translate }}</small>
        } @else if (offer.availability === 'unavailable') {
          <small class="note">{{ 'flash.unavailable' | translate }}</small>
        } @else if (offer.remaining_stock !== null) {
          <small class="note">{{ 'product.left' | translate: { count: offer.remaining_stock } }}</small>
        }
        @if (offer.per_buyer_limit; as limit) {
          <small class="note">{{ 'flash.buyerLimit' | translate: { limit } }}</small>
        }
      }
    </article>
  `,
  styleUrl: './product-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductCardComponent {
  readonly product = input.required<ProductCardProduct>();
  readonly flashOffer = input<FlashSaleItem & { canQuickAdd: boolean; requiresSignIn: boolean }>();
  /** @deprecated Unused (reveal stagger removed); kept so existing `[rank]` bindings compile. */
  readonly rank = input(0);
  readonly productOpened = output<void>();
  /** Smaller rail tile (recently viewed): no wishlist / quick-add overlay. */
  readonly compact = input(false);
  /** `row` is the catalog list view: a thumbnail beside the name and price. */
  readonly layout = input<'tile' | 'row'>('tile');
  readonly appearance = input<'standard' | 'original'>('standard');

  private readonly wishlist = inject(WishlistStore);
  private readonly cart = inject(CartStore);
  readonly purchasesPaused = this.cart.purchasesPaused;
  private readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);
  private readonly guestSheet = inject(GuestSheetService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly router = inject(Router);

  readonly adding = signal(false);

  readonly firstVariant = computed(() => defaultVariant(this.product()));
  private readonly actionVariantId = computed(() => this.flashOffer()?.variant_id ?? this.firstVariant()?.id);
  readonly canQuickAdd = computed(() => this.flashOffer()?.canQuickAdd ?? isVariantAvailable(this.firstVariant()));
  readonly quickAddLabel = computed(() => {
    if (this.purchasesPaused()) return 'purchaseAvailability.short';
    if (this.adding()) return 'product.adding';
    if (this.flashOffer() && !this.canQuickAdd()) return 'flash.unavailable';
    return 'product.addToCart';
  });
  readonly buyerQuote = inject(BuyerPriceService).watch(
    computed(() => this.flashOffer() ? undefined : this.firstVariant()?.id),
    { batch: true },
  );
  readonly displayedVariant = computed(() => {
    const variant = this.flashOffer()?.variant_id ?? this.buyerQuote()?.variant_id;
    return variant !== undefined ? { variant } : null;
  });
  private readonly primaryImage = computed(() => {
    const images = this.product().images;
    return images?.find((img) => img.is_primary) ?? images?.[0];
  });
  readonly image = computed(() => {
    const p = this.product();
    return photoUrl(this.primaryImage()?.url ?? p.image_url, 'products', p.id ?? this.flashOffer()?.variant_id ?? 0);
  });
  readonly imageSources = computed(() => {
    const primary = this.primaryImage();
    return primary?.url ? primary.image_variants : this.product().image_variants;
  });
  readonly imageSizes = computed(() => this.compact() || this.layout() === 'row'
    ? '(max-width: 600px) 45vw, 200px'
    : '(max-width: 700px) 50vw, (max-width: 1150px) 30vw, 320px');
  /** The visible name already labels the tile; only a distinct alt text adds information. */
  readonly imageAlt = computed(() => {
    const alt = this.primaryImage()?.alt_text?.trim();
    return alt && alt !== this.product().name ? alt : '';
  });
  /** "From" only when the product really has a price range; "Estimate" for converted quotes. */
  readonly qualifierKey = computed(() => {
    if (this.flashOffer()) return null;
    const quote = this.buyerQuote();
    if (quote) {
      return quote.display_currency ? 'buyerPrices.estimate' : null;
    }
    const range = this.product().price_range;
    return range && range.min !== range.max ? 'card.from' : null;
  });
  private readonly secondaryImage = computed(() => this.product().images?.find((img) => img !== this.primaryImage()));
  readonly hoverImage = computed(() => this.secondaryImage()?.url ?? this.firstVariant()?.image_url ?? null);
  readonly hoverSources = computed(() => this.secondaryImage()?.url
    ? this.secondaryImage()?.image_variants
    : this.firstVariant()?.image_variants);
  readonly price = computed(() => {
    const offer = this.flashOffer();
    if (offer) return offer.sale_price;
    const quote = this.buyerQuote();
    return quote?.display_unit_amount ?? quote?.payable_unit_amount ?? this.product().price_range?.min ?? this.firstVariant()?.price ?? null;
  });
  readonly priceCurrency = computed(() => {
    const quote = this.buyerQuote();
    return quote?.display_currency ?? quote?.payable_currency ?? this.product().currency;
  });
  readonly compare = computed(() => {
    const offer = this.flashOffer();
    if (offer) return offer.regular_price ?? null;
    const compare = this.firstVariant()?.compare_at_price ?? null;
    const price = this.price();
    if (!price || this.priceCurrency() !== this.product().currency) return null;
    if (!this.buyerQuote() && this.firstVariant()?.price !== price) return null;
    return savePercent(price, compare) ? compare : null;
  });
  readonly isSale = computed(() =>
    this.flashOffer() ? !!this.price() && !!this.compare() : this.buyerQuote()?.flash_applied || this.compare() !== null,
  );
  readonly saved = computed(() => this.wishlist.has(this.actionVariantId()));
  readonly wishlistAddRestriction = computed(() =>
    this.saved() ? null : this.wishlist.addMessageKey(),
  );

  toggleWish(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    const variantId = this.actionVariantId();
    if (variantId === undefined || this.adding()) {
      return;
    }
    if (!this.session.isAuthenticated()) {
      this.guestSheet.show('wishlist');
      return;
    }
    this.wishlist.toggle(variantId);
  }

  quickAdd(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const variantId = this.actionVariantId();
    if (variantId === undefined || !this.canQuickAdd() || this.adding() || this.flashOffer()?.requiresSignIn) {
      return;
    }
    this.adding.set(true);
    this.cart
      .add(variantId)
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
