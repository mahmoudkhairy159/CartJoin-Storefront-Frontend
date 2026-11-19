import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { CheckoutPayload, CheckoutResult, PaymentMethod } from '@domain/models/commerce.model';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { ApiClient } from './api-client.service';

/**
 * `POST checkout` turns the cart into one invoice + one order per vendor. The
 * `Idempotency-Key` header is generated once per attempt by `CheckoutStore`
 * and reused on retry so a double click (or a flaky network) never double
 * charges.
 */
@Injectable({ providedIn: 'root' })
export class CheckoutApi {
  private readonly api = inject(ApiClient);
  private readonly measurement = inject(ShoppingMeasurementStore);

  paymentMethods(): Observable<PaymentMethod[]> {
    return this.api
      .get<PaymentMethod[] | { data: PaymentMethod[] }>('payment/methods')
      .pipe(
        map((result) => (Array.isArray(result) ? result : (result?.data ?? []))),
        map((methods) => [...methods].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))),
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
    return this.api.post<CheckoutResult>(path, payload, {
      headers: {
        'Idempotency-Key': idempotencyKey,
        ...this.measurement.headers(),
        ...(guestToken ? { 'X-Guest-Token': guestToken } : {}),
      },
    });
  }
}

/** Checkout can commit the invoice even if the payment provider call fails. */
export function placedInvoiceId(error: unknown): number | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const id = Number(error.error?.errors?.invoice_id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
