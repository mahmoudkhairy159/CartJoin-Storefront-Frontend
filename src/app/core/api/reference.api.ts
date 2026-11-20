import { Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import {
  ReferenceCache,
  type ReferenceCacheDomain,
  type ReferenceCacheParams,
} from '@cartjoin/dashboard-core/reference-cache';
import { Observable, catchError, map, of } from 'rxjs';
import { offsetPageParams } from '@cartjoin/dashboard-core/pagination';

import { AreaEntry, Currency } from '@domain/models/customer.model';
import { Paginated } from '@core/models/paginated.model';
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
export type AreaLevel = 'countries' | 'states' | 'cities';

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
    return this.currencyPage().pipe(map((page) => page.items));
  }

  currencyPage(page = 1): Observable<Paginated<Currency>> {
    const params = offsetPageParams(page, 24);
    return this.read('currencies', params, () => this.api.list<Currency>('currencies', { params }));
  }

  currency(id: number): Observable<Currency | undefined> {
    return this.read('currencies', { id }, () => this.api.get<Currency>(`currencies/${id}`));
  }

  areaPage(level: AreaLevel, parent?: number, page = 1, search = ''): Observable<Paginated<AreaEntry>> {
    const params = {
      ...offsetPageParams(page, 30),
      country_id: level === 'states' ? parent : undefined,
      state_id: level === 'cities' ? parent : undefined,
      search: search || undefined,
    };
    const load = () => this.api.list<AreaEntry>(`area/${level}`, { params });
    return search ? load() : this.read('geography', { level, ...params }, load);
  }

  area(level: AreaLevel, id: number): Observable<AreaEntry | undefined> {
    return this.read('geography', { level, id }, () =>
      this.api.get<AreaEntry>(`area/${level}/${id}`),
    );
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

}
