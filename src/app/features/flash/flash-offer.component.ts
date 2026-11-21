import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { FlashSaleItem } from '@domain/models/catalog.model';
import { PhotoComponent } from '@shared/components/photo/photo.component';
import { MoneyPipe } from '@shared/pipes/money.pipe';

/**
 * A flash-sale offer rendered as the shared product tile (`.pcard`, same
 * stylesheet as `<app-product-card>`): links the exact offered variant and
 * shows sale price first, regular price struck after it.
 */
@Component({
  selector: 'app-flash-offer',
  imports: [MoneyPipe, RouterLink, TranslatePipe, PhotoComponent],
  template: `
    @if (slug(); as productSlug) {
      <article class="pcard">
        <div class="media">
          <app-photo [src]="image()" [alt]="name() ?? ''" ratio="4/5" preview="corner" />
          <a
            class="product-link"
            [routerLink]="['/product', productSlug]"
            [queryParams]="{ variant: item().variant_id }"
            tabindex="-1"
            aria-hidden="true"
          ></a>
          @if (item().regular_price && item().sale_price) {
            <span class="stamp sale">{{ 'card.sale' | translate }}</span>
          }
        </div>
        <a class="meta" [routerLink]="['/product', productSlug]" [queryParams]="{ variant: item().variant_id }">
          <h3 [attr.title]="name()"><bdi>{{ name() }}</bdi></h3>
          @if (item().sale_price; as salePrice) {
            <span class="price-row">
              <b class="price">{{ salePrice | money: currency() }}</b>
              @if (item().regular_price; as originalPrice) {
                <s class="compare">{{ originalPrice | money: currency() }}</s>
              }
            </span>
          }
        </a>
        @if (item().availability === 'sold_out') {
          <small class="note">{{ 'flash.soldOut' | translate }}</small>
        } @else if (item().availability === 'unavailable') {
          <small class="note">{{ 'flash.unavailable' | translate }}</small>
        } @else if (item().remaining_stock !== null) {
          <small class="note">{{ 'product.left' | translate: { count: item().remaining_stock } }}</small>
        }
        @if (item().per_buyer_limit; as limit) {
          <small class="note">{{ 'flash.buyerLimit' | translate: { limit } }}</small>
        }
      </article>
    }
  `,
  styleUrl: '../../shared/components/product-card/product-card.component.scss',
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
