import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import {
  BasketVersion,
  Cart,
  CheckoutPayload,
  CheckoutRecovery,
  CheckoutResult,
  CheckoutSummary,
  PaymentMethod,
} from '@domain/models/commerce.model';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { SKIP_CUSTOMER_TOKEN } from '@core/interceptors/api-request';
import { ApiClient } from './api-client.service';

/**
 * `POST checkout` turns the cart into one invoice + one order per vendor. The
 * `Idempotency-Key` header is generated once per attempt by `CheckoutStore`
 * and reused to identify retries of the same purchase. Payment status and
 * retry eligibility are managed separately by the backend.
 */
@Injectable({ providedIn: 'root' })
export class CheckoutApi {
  private readonly api = inject(ApiClient);
  private readonly measurement = inject(ShoppingMeasurementStore);

  paymentMethods(): Observable<PaymentMethod[]> {
    return this.api.get<PaymentMethod[] | { data: PaymentMethod[] }>('payment/methods').pipe(
      map((result) => (Array.isArray(result) ? result : (result?.data ?? []))),
      map((methods) => [...methods].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))),
    );
  }

  // Explicit paths bypass guest basket renewal. A new capability is never
  // substituted during recovery, confirmation, or an intentional repeat.
  private options(guestToken?: string, key?: string) {
    return {
      headers: {
        ...(guestToken ? { 'X-Guest-Token': guestToken } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      context: new HttpContext().set(SKIP_CUSTOMER_TOKEN, !!guestToken),
    };
  }

  start(version: BasketVersion, key: string, guestToken?: string, restart = false) {
    return this.api.post<CheckoutSummary>(
      guestToken ? 'guest/checkout/start' : 'checkout/start',
      { ...version, ...(restart && { restart }) },
      this.options(guestToken, key),
    );
  }

  recover(guestToken?: string) {
    return this.api.get<CheckoutRecovery>(
      guestToken ? 'guest/checkout/recover' : 'checkout/recover',
      this.options(guestToken),
    );
  }

  status(id: string, guestToken?: string) {
    return this.api.get<CheckoutSummary>(
      `${guestToken ? 'guest/' : ''}checkout/${encodeURIComponent(id)}`,
      this.options(guestToken),
    );
  }

  buyAgain(
    id: string,
    current: Omit<CheckoutRecovery, 'checkouts'>,
    key: string,
    guestToken?: string,
  ) {
    return this.api.post<Cart>(
      `${guestToken ? 'guest/' : ''}checkout/${encodeURIComponent(id)}/buy-again`,
      { purchase_cycle: current.purchase_cycle, basket_version: current.basket_version },
      this.options(guestToken, key),
    );
  }

  checkout(
    payload: CheckoutPayload,
    idempotencyKey: string,
    guestToken?: string,
  ): Observable<CheckoutResult | undefined> {
    // Use the exact guest principal from the original attempt. The regular
    // shopping resolver can obtain a new guest principal for an unfixed path.
    const path = guestToken ? 'guest/checkout' : 'checkout';
    const options = this.options(guestToken, idempotencyKey);
    return this.api.post<CheckoutResult>(path, payload, {
      ...options,
      headers: { ...options.headers, ...this.measurement.headers() },
    });
  }
}

/** Checkout can commit the invoice even if the payment provider call fails. */
export function placedInvoiceId(error: unknown): number | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const id = Number(error.error?.errors?.invoice_id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
