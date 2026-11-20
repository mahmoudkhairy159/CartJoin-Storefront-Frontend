import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { Cart, Wishlist } from '@domain/models/commerce.model';
import { ApiClient } from './api-client.service';

/** `wishlist/*` — per variant, session + tenant header required. */
@Injectable({ providedIn: 'root' })
export class WishlistApi {
  private readonly api = inject(ApiClient);

  get(page = 1): Observable<Wishlist | undefined> {
    return this.api.get<Wishlist>('wishlist', { params: { page } });
  }

  add(variantId: number): Observable<Wishlist | undefined> {
    return this.api.post<Wishlist>('wishlist/items', { variant_id: variantId });
  }

  remove(variantId: number): Observable<Wishlist | undefined> {
    return this.api.delete<Wishlist>(`wishlist/items/${variantId}`);
  }

  moveToCart(variantId: number): Observable<Cart | undefined> {
    return this.api.post<Cart>(`wishlist/items/${variantId}/move-to-cart`);
  }
}
