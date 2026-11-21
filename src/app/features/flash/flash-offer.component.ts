import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { SessionStore } from '@core/auth/session.store';
import { BuyerPriceService } from '@core/state/buyer-price.service';
import { CartStore } from '@core/state/cart.store';
import { FlashSaleItem } from '@domain/models/catalog.model';
import { ProductCardComponent } from '@shared/components/product-card/product-card.component';

@Component({
  selector: 'app-flash-offer',
  imports: [ProductCardComponent],
  template: `
    @if (product(); as product) {
      <app-product-card [product]="product" [flashOffer]="offer()" />
    }
  `,
  styles: ':host { display: block; min-width: 0; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FlashOfferComponent {
  readonly item = input.required<FlashSaleItem>();
  readonly campaignCurrency = input<string>();
  readonly campaignLive = input(false);

  private readonly session = inject(SessionStore);
  private readonly cart = inject(CartStore);

  readonly product = computed(() => {
    const item = this.item();
    const product = item.product;
    const slug = item.product_slug ?? product?.slug;
    if (!slug) return null;

    return {
      ...product,
      id: item.product_id ?? product?.id,
      slug,
      name: item.product_name ?? product?.name ?? '',
      image_url: item.image_url ?? product?.image_url,
      images: item.image_url ? undefined : product?.images,
      image_variants: item.image_url ? undefined : product?.image_variants,
      currency: item.currency ?? this.campaignCurrency() ?? product?.currency,
    };
  });

  private readonly quantityAfterAdd = computed(() => {
    const variantId = this.item().variant_id;
    const line = this.cart.items().find(({ variant }) => variant.id === variantId);
    return (line?.quantity ?? 0) + 1;
  });

  private readonly canAddQuantity = computed(() => {
    const item = this.item();
    const available = item.available_to_sell ?? (item.availability
      ? item.availability === 'available'
      : item.remaining_stock !== 0);
    return this.campaignLive() && item.sale_price !== null && available
      && (item.remaining_stock === null || this.quantityAfterAdd() <= item.remaining_stock);
  });

  private readonly limitedOfferVariantId = computed(() =>
    this.item().per_buyer_limit && this.session.isAuthenticated() && this.canAddQuantity()
      ? this.item().variant_id
      : undefined,
  );
  private readonly limitedOfferQuote = inject(BuyerPriceService).watch(this.limitedOfferVariantId, {
    quantity: this.quantityAfterAdd,
  });

  readonly offer = computed(() => {
    const item = this.item();
    const requiresSignIn = !!item.per_buyer_limit && !this.session.isAuthenticated();
    const canQuickAdd = this.canAddQuantity()
      && (!item.per_buyer_limit || requiresSignIn || this.limitedOfferQuote()?.flash_applied === true);
    return { ...item, canQuickAdd, requiresSignIn };
  });
}
