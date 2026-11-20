import { Injectable, inject } from '@angular/core';
import { Observable, concatMap, map } from 'rxjs';

import {
  Cart,
  CartItem,
  GiftCardApplication,
  ShippingEstimateRequest,
  ShippingMethod,
} from '@domain/models/commerce.model';
import { LoyaltyRedemptionPreview } from '@domain/models/money-loyalty.model';
import { WalletPreview } from '@domain/models/money-loyalty.model';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { ApiClient } from './api-client.service';

export interface WalletShippingContext {
  shipping_method_id: number;
  shipping_address: {
    country: string;
    state?: string | null;
    city?: string | null;
    postal_code?: string | null;
  };
}

/** `cart/*` — every call needs a session and the tenant header (else 422). */
@Injectable({ providedIn: 'root' })
export class CartApi {
  private readonly api = inject(ApiClient);
  private readonly measurement = inject(ShoppingMeasurementStore);

  get(): Observable<Cart | undefined> {
    return this.api.get<Cart>('cart');
  }

  addItem(variantId: number, quantity = 1): Observable<Cart | undefined> {
    // Item mutations return { item }, not a Cart. Reload server-priced totals and quantities.
    return this.api
      .post<{ item: CartItem }>(
        'cart/items',
        { variant_id: variantId, quantity },
        { headers: this.measurement.headers() },
      )
      .pipe(concatMap(() => this.get()));
  }

  /** quantity 0 removes the line. */
  updateItem(itemId: number, quantity: number): Observable<Cart | undefined> {
    return this.api
      .put<{ item: CartItem }>(
        `cart/items/${itemId}`,
        { quantity },
        { headers: this.measurement.headers() },
      )
      .pipe(concatMap(() => this.get()));
  }

  removeItem(itemId: number): Observable<Cart | undefined> {
    return this.api.delete<void>(`cart/items/${itemId}`).pipe(concatMap(() => this.get()));
  }

  applyCoupon(code: string): Observable<Cart | undefined> {
    return this.api.post<Cart>('cart/coupon', { code });
  }

  removeCoupon(): Observable<Cart | undefined> {
    return this.api.delete<Cart>('cart/coupon');
  }

  applyGiftCard(code: string, requestedAmount?: string): Observable<Cart | undefined> {
    return this.api
      .post<GiftCardApplication>('cart/gift-cards', { code, requested_amount: requestedAmount })
      .pipe(concatMap(() => this.get()));
  }

  applyOwnedGiftCard(publicId: string): Observable<Cart | undefined> {
    return this.api
      .post<GiftCardApplication>('cart/gift-cards', { public_id: publicId })
      .pipe(concatMap(() => this.get()));
  }

  removeGiftCard(applicationId: number): Observable<Cart | undefined> {
    return this.api.delete<void>(`cart/gift-cards/${applicationId}`).pipe(concatMap(() => this.get()));
  }

  shippingEstimate(payload: ShippingEstimateRequest): Observable<ShippingMethod[]> {
    return this.api
      .post<ShippingMethod[] | { data: ShippingMethod[] }>('cart/shipping-estimate', payload)
      .pipe(map((result) => (Array.isArray(result) ? result : (result?.data ?? []))));
  }

  /**
   * `POST cart/wallet/preview` — requires `currency_id` (WalletPreviewRequest).
   * `currencyId` comes from the customer's selected currency (PreferencesStore).
   */
  walletPreview(
    currencyId: number,
    shipping?: WalletShippingContext,
  ): Observable<WalletPreview | undefined> {
    return this.api.post<WalletPreview>('cart/wallet/preview', {
      currency_id: currencyId,
      use_maximum: 1,
      ...shipping,
    });
  }

  /**
   * `PUT cart/wallet` — ApplyWalletRequest needs `currency_id`,
   * `policy_checksum` (from the preview) and an Idempotency-Key header.
   */
  applyWallet(
    preview: WalletPreview,
    key: string,
    shipping?: WalletShippingContext,
  ): Observable<Cart | undefined> {
    return this.api
      .put(
        'cart/wallet',
        {
          currency_id: preview.currency_id,
          use_maximum: 1,
          ...shipping,
          policy_checksum: preview.policy_checksum,
          quote_revision: preview.quote_revision,
        },
        { headers: { 'Idempotency-Key': key } },
      )
      .pipe(concatMap(() => this.get()));
  }

  removeWallet(holdId: string, key: string): Observable<Cart | undefined> {
    return this.api
      .delete('cart/wallet', {
        headers: { 'Idempotency-Key': key },
        params: { hold_public_id: holdId },
      })
      .pipe(concatMap(() => this.get()));
  }

  /**
   * `POST cart/loyalty-redemption/preview` — requires `points_requested`
   * (PreviewLoyaltyRedemptionRequest).
   */
  loyaltyPreview(
    currencyId: number,
    points: number,
  ): Observable<LoyaltyRedemptionPreview | undefined> {
    return this.api.post<LoyaltyRedemptionPreview>('cart/loyalty-redemption/preview', {
      currency_id: currencyId,
      points_requested: points,
    });
  }

  /**
   * `PUT cart/loyalty-redemption` — ApplyLoyaltyRedemptionRequest requires
   * `points_requested`, `policy_checksum` and `idempotency_key` **in the body**
   * (there is no header→body mapping server-side). The key stays stable for
   * retries of one attempt; the caller keeps it until success or input change.
   */
  applyLoyalty(
    points: number,
    policyChecksum: string,
    idempotencyKey: string,
  ): Observable<Cart | undefined> {
    return this.api.put<Cart>(
      'cart/loyalty-redemption',
      {
        points_requested: points,
        policy_checksum: policyChecksum,
        idempotency_key: idempotencyKey,
      },
      { headers: { 'Idempotency-Key': idempotencyKey } },
    ).pipe(concatMap(() => this.get()));
  }

  removeLoyalty(): Observable<Cart | undefined> {
    return this.api.delete('cart/loyalty-redemption').pipe(concatMap(() => this.get()));
  }
}
