import { Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import {
  ReferenceCache,
  type ReferenceCacheDomain,
  type ReferenceCacheParams,
} from '@cartjoin/dashboard-core/reference-cache';
import { Observable, catchError, map, of } from 'rxjs';

import { AreaEntry, Currency } from '@domain/models/customer.model';
import { Branch } from '@domain/models/storefront.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { isCmsEditorPreview } from '@core/state/cms-editor-preview-path';
import { TenantService } from '@core/tenant/tenant.service';
import { environment } from '@env/environment';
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
  private readonly cache = inject(ReferenceCache);
  private readonly prefs = inject(PreferencesStore);
  private readonly tenant = inject(TenantService);
  private readonly document = inject(DOCUMENT);

  read<T>(domain: ReferenceCacheDomain, params: ReferenceCacheParams, load: () => Observable<T>): Observable<T> {
    const location = this.document.location;
    const scope = location && !isCmsEditorPreview(location.pathname)
      ? JSON.stringify([environment.apiBaseUrl, location.origin, this.tenant.tenantId()])
      : null;
    return this.cache.read({ domain, scope, locale: this.prefs.language(), params }, load);
  }

  currencies(): Observable<Currency[]> {
    // The index paginates at 10 by default — ask for the full active list so
    // the footer switcher has every currency, not just the first page.
    return this.read('currencies', { per_page: 250 }, () =>
      this.api.get<ListEnvelope<Currency>>('currencies', { params: { per_page: 250 } }))
      .pipe(map(asArray));
  }

  countries(): Observable<AreaEntry[]> {
    // Same full-catalogue + ascending fix as AccountApi: the Area index
    // paginates at 15 name-descending, hiding Egypt on an Egyptian storefront.
    return this.areas('countries');
  }

  states(countryId: number): Observable<AreaEntry[]> {
    return this.areas('states', { country_id: countryId });
  }

  cities(stateId: number): Observable<AreaEntry[]> {
    return this.areas('cities', { state_id: stateId });
  }

  branches(): Observable<Branch[]> {
    return this.read('public-branches', {}, () => this.api.get<ListEnvelope<Branch>>('tenant-branches'))
      .pipe(map(asArray));
  }

  customerAuthConfig(): Observable<CustomerAuthConfig> {
    return this.read('configuration', { name: 'customer-auth' }, () =>
      this.api.get<Record<string, { value: number | string }>>('configs/web'),
    ).pipe(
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

  private areas(level: 'countries' | 'states' | 'cities', parent: Record<string, number> = {}): Observable<AreaEntry[]> {
    const params = { ...parent, per_page: 300 };
    return this.read('geography', { level, ...params }, () =>
      this.api.list<AreaEntry>(`area/${level}`, { params }),
    ).pipe(map((page) => [...page.items].sort((a, b) => a.name.localeCompare(b.name))));
  }
}
