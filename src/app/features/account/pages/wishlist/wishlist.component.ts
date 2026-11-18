import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideAngularModule, ShoppingBag, X } from 'lucide-angular';

import { WishlistStore } from '@core/state/wishlist.store';
import { WishlistItem } from '@domain/models/commerce.model';
import { compareMoney } from '@domain/money';
import { EmptyStateComponent, ProductCardComponent } from '@shared/components';
import { provideLucideIcons } from '@shared/icons';
import { wishlistItemToProduct } from '../../../commerce-common/product-adapters';

/** Saved variants as product cards with "Move to cart" / remove. */
@Component({
  selector: 'app-account-wishlist',
  imports: [
    RouterLink,
    TranslatePipe,
    ProductCardComponent,
    EmptyStateComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ShoppingBag, X })],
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
