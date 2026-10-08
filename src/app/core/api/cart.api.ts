import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import {
  Cart,
  CouponEvaluation,
  ShippingEstimateRequest,
  ShippingMethod,
} from '@domain/models/commerce.model';
import { LoyaltyRedemptionPreview } from '@domain/models/money-loyalty.model';
import { WalletPreview } from '@domain/models/money-loyalty.model';
import { ApiClient } from './api-client.service';

/** `cart/*` — every call needs a session and the tenant header (else 422). */
@Injectable({ providedIn: 'root' })
export class CartApi {
  private readonly api = inject(ApiClient);

  get(): Observable<Cart | undefined> {
    return this.api.get<Cart>('cart');
  }

  addItem(variantId: number, quantity = 1): Observable<Cart | undefined> {
    return this.api.post<Cart>('cart/items', { variant_id: variantId, quantity });
  }

  /** quantity 0 removes the line. */
  updateItem(itemId: number, quantity: number): Observable<Cart | undefined> {
    return this.api.put<Cart>(`cart/items/${itemId}`, { quantity });
  }

  removeItem(itemId: number): Observable<Cart | undefined> {
    return this.api.delete<Cart>(`cart/items/${itemId}`);
  }

  applyCoupon(code: string): Observable<Cart | undefined> {
    return this.api.post<Cart>('cart/coupon', { code });
  }

  removeCoupon(): Observable<Cart | undefined> {
    return this.api.delete<Cart>('cart/coupon');
  }

  /** `POST coupons/apply` — evaluates only; returns eligibility + reason_code. */
  evaluateCoupon(code: string): Observable<CouponEvaluation | undefined> {
    return this.api.post<CouponEvaluation>('coupons/apply', { code });
  }

  applyGiftCard(code: string, requestedAmount?: string): Observable<Cart | undefined> {
    return this.api.post<Cart>('cart/gift-cards', { code, requested_amount: requestedAmount });
  }

  removeGiftCard(applicationId: number): Observable<Cart | undefined> {
    return this.api.delete<Cart>(`cart/gift-cards/${applicationId}`);
  }

  shippingEstimate(payload: ShippingEstimateRequest): Observable<ShippingMethod[]> {
    return this.api
      .post<ShippingMethod[] | { data: ShippingMethod[] }>('cart/shipping-estimate', payload)
      .pipe(map((result) => (Array.isArray(result) ? result : (result?.data ?? []))));
  }

  walletPreview(): Observable<WalletPreview | undefined> {
    return this.api.post<WalletPreview>('cart/wallet/preview');
  }

  applyWallet(amount?: string): Observable<Cart | undefined> {
    return this.api.put<Cart>('cart/wallet', amount ? { amount } : undefined);
  }

  removeWallet(): Observable<Cart | undefined> {
    return this.api.delete<Cart>('cart/wallet');
  }

  loyaltyPreview(points: number): Observable<LoyaltyRedemptionPreview | undefined> {
    return this.api.post<LoyaltyRedemptionPreview>('cart/loyalty-redemption/preview', { points });
  }

  applyLoyalty(points: number): Observable<Cart | undefined> {
    return this.api.put<Cart>('cart/loyalty-redemption', { points });
  }

  removeLoyalty(): Observable<Cart | undefined> {
    return this.api.delete<Cart>('cart/loyalty-redemption');
  }
}
