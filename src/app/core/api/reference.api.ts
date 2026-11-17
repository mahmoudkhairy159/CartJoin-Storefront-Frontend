import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';

import { AreaEntry, Currency } from '@domain/models/customer.model';
import { Branch } from '@domain/models/storefront.model';
import { ApiClient } from './api-client.service';
import { ListEnvelope, asArray } from './storefront.api';

export const DEFAULT_CUSTOMER_AUTH_CONFIG = {
  phoneLogin: true,
  dualLogin: true,
  smsOtp: true,
  resendCooldownSeconds: 60,
};

type CustomerAuthConfig = typeof DEFAULT_CUSTOMER_AUTH_CONFIG;

/**
 * Reference data shared by the layout and the checkout/address forms:
 * currencies, the Area module (country → state → city), tenant branches and
 * public customer authentication settings.
 */
@Injectable({ providedIn: 'root' })
export class ReferenceApi {
  private readonly api = inject(ApiClient);

  currencies(): Observable<Currency[]> {
    // The index paginates at 10 by default — ask for the full active list so
    // the footer switcher has every currency, not just the first page.
    return this.api
      .get<ListEnvelope<Currency>>('currencies', { params: { per_page: 250 } })
      .pipe(map(asArray));
  }

  countries(): Observable<AreaEntry[]> {
    // Same full-catalogue + ascending fix as AccountApi: the Area index
    // paginates at 15 name-descending, hiding Egypt on an Egyptian storefront.
    return this.api
      .get<ListEnvelope<AreaEntry>>('area/countries', { params: { per_page: 300 } })
      .pipe(
        map(asArray),
        map((list) => [...list].sort((a, b) => a.name.localeCompare(b.name))),
      );
  }

  states(countryId: number): Observable<AreaEntry[]> {
    return this.api
      .get<ListEnvelope<AreaEntry>>(`area/states/country/${countryId}`, {
        params: { per_page: 300 },
      })
      .pipe(
        map(asArray),
        map((list) => [...list].sort((a, b) => a.name.localeCompare(b.name))),
      );
  }

  cities(stateId: number): Observable<AreaEntry[]> {
    return this.api
      .get<ListEnvelope<AreaEntry>>(`area/cities/state/${stateId}`, { params: { per_page: 300 } })
      .pipe(
        map(asArray),
        map((list) => [...list].sort((a, b) => a.name.localeCompare(b.name))),
      );
  }

  branches(): Observable<Branch[]> {
    return this.api.get<ListEnvelope<Branch>>('tenant-branches').pipe(map(asArray));
  }

  customerAuthConfig(): Observable<CustomerAuthConfig> {
    return this.api.get<Record<string, { value: number | string }>>('configs/web').pipe(
      map((config) => {
        const defaults = DEFAULT_CUSTOMER_AUTH_CONFIG;
        const enabled = (key: string, fallback: boolean) =>
          Number(config?.[key]?.value ?? Number(fallback)) === 1;
        const cooldown = Number(
          config?.['auth_user_otp_resend_cooldown_seconds']?.value ??
            defaults.resendCooldownSeconds,
        );

        return {
          phoneLogin: enabled('auth_user_phone_login_enabled', defaults.phoneLogin),
          dualLogin: enabled('auth_user_dual_login_enabled', defaults.dualLogin),
          smsOtp: enabled('auth_user_sms_otp_enabled', defaults.smsOtp),
          resendCooldownSeconds:
            Number.isSafeInteger(cooldown) && cooldown >= 0
              ? cooldown
              : defaults.resendCooldownSeconds,
        };
      }),
      catchError(() => of(DEFAULT_CUSTOMER_AUTH_CONFIG)),
    );
  }
}
