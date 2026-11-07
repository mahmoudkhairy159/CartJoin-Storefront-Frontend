import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { AreaEntry, Currency } from '@domain/models/customer.model';
import { Branch } from '@domain/models/storefront.model';
import { ApiClient } from './api-client.service';
import { ListEnvelope, asArray } from './storefront.api';

/**
 * Reference data shared by the layout and the checkout/address forms:
 * currencies, the Area module (country → state → city), tenant branches and
 * public customer authentication settings.
 */
@Injectable({ providedIn: 'root' })
export class ReferenceApi {
  private readonly api = inject(ApiClient);

  currencies(): Observable<Currency[]> {
    return this.api.get<ListEnvelope<Currency>>('currencies').pipe(map(asArray));
  }

  countries(): Observable<AreaEntry[]> {
    return this.api.get<ListEnvelope<AreaEntry>>('area/countries').pipe(map(asArray));
  }

  states(countryId: number): Observable<AreaEntry[]> {
    return this.api.get<ListEnvelope<AreaEntry>>(`area/states/country/${countryId}`).pipe(map(asArray));
  }

  cities(stateId: number): Observable<AreaEntry[]> {
    return this.api.get<ListEnvelope<AreaEntry>>(`area/cities/state/${stateId}`).pipe(map(asArray));
  }

  branches(): Observable<Branch[]> {
    return this.api.get<ListEnvelope<Branch>>('tenant-branches').pipe(map(asArray));
  }

  otpResendCooldown(): Observable<number> {
    return this.api.get<{ auth_user_otp_resend_cooldown_seconds?: { value: number | string } }>(
      'configs/web',
    ).pipe(map((config) => {
      const value = Number(config?.auth_user_otp_resend_cooldown_seconds?.value ?? 60);
      return Number.isSafeInteger(value) && value >= 0 ? value : 60;
    }));
  }
}
