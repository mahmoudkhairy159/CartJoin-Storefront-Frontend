import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { FlashSaleItem } from '@domain/models/catalog.model';
import { MoneyPipe } from '@shared/pipes/money.pipe';

@Component({
  selector: 'app-flash-offer',
  imports: [MoneyPipe, RouterLink, TranslatePipe],
  template: `
    @if (slug(); as productSlug) {
      <a class="offer" [routerLink]="['/product', productSlug]" [queryParams]="{ variant: item().variant_id }">
        @if (image(); as url) {
          <img [src]="url" alt="" loading="lazy" width="280" height="220" />
        }
        <h3>{{ name() }}</h3>
        @if (item().sale_price; as salePrice) {
          <div class="price">
            @if (item().regular_price; as originalPrice) {
              <s>{{ originalPrice | money: currency() }}</s>
            }
            <span>{{ salePrice | money: currency() }}</span>
          </div>
        }
      </a>
      @if (item().availability === 'sold_out') {
        <small>{{ 'flash.soldOut' | translate }}</small>
      } @else if (item().availability === 'unavailable') {
        <small>{{ 'flash.unavailable' | translate }}</small>
      } @else if (item().remaining_stock !== null) {
        <small>{{ 'product.left' | translate: { count: item().remaining_stock } }}</small>
      }
      @if (item().per_buyer_limit; as limit) {
        <small>{{ 'flash.buyerLimit' | translate: { limit } }}</small>
      }
    }
  `,
  styles: [`
    .offer { display: block; color: inherit; }
    img { width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: cover; border-radius: var(--radius, 0); }
    h3 { margin-block: .5rem .25rem; font: inherit; font-weight: 600; }
    .price { display: flex; gap: .75rem; flex-wrap: wrap; }
    s, small { color: var(--muted); }
    small { display: block; margin-block-start: .25rem; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FlashOfferComponent {
  readonly item = input.required<FlashSaleItem>();
  readonly campaignCurrency = input<string>();
  readonly slug = computed(() => this.item().product_slug ?? this.item().product?.slug);
  readonly name = computed(() => this.item().product_name ?? this.item().product?.name);
  readonly image = computed(() => this.item().image_url ?? this.item().product?.image_url);
  readonly currency = computed(() => this.item().currency ?? this.campaignCurrency() ?? this.item().product?.currency);
}
