import { Injectable, inject } from '@angular/core';
import { ApiClient } from '@core/api/api-client.service';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';

interface GuestClaimResult {
  claimed: boolean;
  guest_access_retained: boolean;
}

@Injectable({ providedIn: 'root' })
export class GuestAccountApi {
  private readonly api = inject(ApiClient);
  private readonly measurement = inject(ShoppingMeasurementStore);

  requestCode(invoiceId: number) {
    return this.api.post('guest/claim/request', { invoice_id: invoiceId });
  }

  claim(invoiceId: number, code: string, password: string) {
    return this.api.post<GuestClaimResult>(
      'guest/claim',
      {
        invoice_id: invoiceId,
        code,
        ...(password ? { password, password_confirmation: password } : {}),
      },
      { headers: this.measurement.headers() },
    );
  }
}
