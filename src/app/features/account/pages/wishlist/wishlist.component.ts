import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { WishlistStore } from '@core/state/wishlist.store';
import { WishlistItem } from '@domain/models/commerce.model';
import { compareMoney } from '@domain/money';
import { EmptyStateComponent, ProductCardComponent, SkeletonComponent } from '@shared/components';
import { wishlistItemToProduct } from '../../../commerce-common/product-adapters';
import { IconComponent } from '@shared/icons';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';

/** Saved variants as product cards with "Move to cart" / remove. */
@Component({
  selector: 'app-account-wishlist',
  imports: [
    RouterLink,
    TranslatePipe,
    ProductCardComponent,
    EmptyStateComponent,
    SkeletonComponent,
    IconComponent,
    PageNavComponent,
  ],
  templateUrl: './wishlist.component.html',
  styleUrl: './wishlist.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WishlistComponent {
  readonly wishlist = inject(WishlistStore);

  constructor() {
    // Arriving on the page always syncs from the server — the store can hold
    // a stale list after SPA sign-in or a mutation answered on another tab.
    this.wishlist.refresh();
  }

  readonly cards = computed(() =>
    this.wishlist.items().map((item) => ({
      item,
      product: wishlistItemToProduct(item),
      dropped: compareMoney(item.variant.price, item.price) < 0,
    })),
  );

  moveToCart(item: WishlistItem): void {
    this.wishlist.moveToCart(item.variant.id);
  }

  remove(item: WishlistItem): void {
    this.wishlist.remove(item.variant.id);
  }
}
