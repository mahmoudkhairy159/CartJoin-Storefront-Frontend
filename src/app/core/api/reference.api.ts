import { Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import {
  ReferenceCache,
  type ReferenceCacheDomain,
  type ReferenceCacheParams,
} from '@cartjoin/dashboard-core/reference-cache';
import { Observable, catchError, map, of, throwError, timeout } from 'rxjs';
import { MAX_PAGE_SIZE, offsetPageParams } from '@cartjoin/dashboard-core/pagination';

import { AreaEntry, Currency } from '@domain/models/customer.model';
import { Paginated, RawPaginated } from '@core/models/paginated.model';
import { Branch } from '@domain/models/storefront.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { isCmsEditorPreview } from '@core/state/cms-editor-preview-path';
import { INLINE_REQUEST_ERRORS, SILENT_BACKGROUND_REQUEST, SKIP_CUSTOMER_TOKEN, SKIP_LEGACY_SESSION_ID } from '@core/interceptors/api-request';
import { TenantService } from '@core/tenant/tenant.service';
import { environment } from '@env/environment';
import { ApiClient } from './api-client.service';
import {
  CustomerAuthCapabilities,
  UNKNOWN_CUSTOMER_AUTH_CAPABILITIES,
  customerAuthCapabilities,
  legacyCustomerAuthCapabilities,
} from './customer-auth-capabilities';
export type AreaLevel = 'countries' | 'states' | 'cities';

const CURRENCY_PAGE_SIZE = 24;

function validCurrency(currency: Currency | undefined): currency is Currency {
  return !!currency && Number.isSafeInteger(currency.id) && currency.id > 0
    && typeof currency.code === 'string' && /^[A-Z]{3}$/.test(currency.code)
    && typeof currency.name === 'string' && !!currency.name.trim()
    && (currency.symbol === null || typeof currency.symbol === 'string');
}

// A missing list must not look like an empty catalogue and retire a saved choice.
function currencyPageResult(raw: RawPaginated<Currency> | undefined, page: number): Paginated<Currency> {
  const items = raw?.data;
  const pagination = raw?.pagination;
  if (!Array.isArray(items) || !pagination) throw new Error('Missing currency page');
  const { mode, current_page, last_page, per_page, total, from, to } = pagination;
  if ((mode !== undefined && mode !== 'offset') || current_page !== page || page > last_page
    || !Number.isSafeInteger(per_page) || per_page < 1 || per_page > MAX_PAGE_SIZE
    || !Number.isSafeInteger(total) || total < 0 || last_page !== Math.max(1, Math.ceil(total / per_page))) {
    throw new Error('Unexpected currency pagination');
  }
  const offset = (page - 1) * per_page;
  if (items.length !== Math.min(per_page, total - offset)
    || from !== (items.length ? offset + 1 : null) || to !== (items.length ? offset + items.length : null)
    || !items.every(validCurrency) || new Set(items.map((currency) => currency.id)).size !== items.length) {
    throw new Error('Invalid currency rows');
  }
  return { items, pagination };
}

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

  private cacheScope(): string | null {
    const location = this.document.location;
    return location && !isCmsEditorPreview(location.pathname)
      ? JSON.stringify([environment.apiBaseUrl, location.origin, this.tenant.tenantId()])
      : null;
  }

  read<T>(domain: ReferenceCacheDomain, params: ReferenceCacheParams, load: () => Observable<T>): Observable<T> {
    return this.cache.read({ domain, scope: this.cacheScope(), locale: this.prefs.language(), params }, load);
  }

  /** A changed catalogue invalidates this store's pages, including the footer's first page. */
  invalidateCurrencyPages(): void {
    const scope = this.cacheScope();
    if (scope) this.cache.invalidate('currencies', { scope, params: { per_page: CURRENCY_PAGE_SIZE } });
  }

  currencyPage(page = 1): Observable<Paginated<Currency>> {
    const params = offsetPageParams(page, CURRENCY_PAGE_SIZE);
    // The footer can start the shared request before the profile's inline retry is mounted.
    const context = new HttpContext().set(INLINE_REQUEST_ERRORS, true);
    return this.read('currencies', params, () =>
      this.api.get<RawPaginated<Currency>>('currencies', { params, context }).pipe(
        timeout({ first: 10_000 }),
        map((raw) => currencyPageResult(raw, page)),
      ),
    );
  }

  currency(id: number): Observable<Currency> {
    const context = new HttpContext().set(INLINE_REQUEST_ERRORS, true);
    return this.read('currencies', { id }, () =>
      this.api.get<Currency>(`currencies/${id}`, { context }).pipe(
        timeout({ first: 10_000 }),
        map((currency) => {
          if (!validCurrency(currency) || currency.id !== id) throw new Error('Unexpected currency');
          return currency;
        }),
      ),
    );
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

  branches(page: number): Observable<Paginated<Branch>> {
    const params = offsetPageParams(page, 12);
    return this.read('public-branches', params, () => this.api.list<Branch>('tenant-branches', { params }));
  }

  customerAuthConfig(): Observable<CustomerAuthCapabilities> {
    const context = new HttpContext()
      .set(SILENT_BACKGROUND_REQUEST, true)
      .set(SKIP_CUSTOMER_TOKEN, true)
      .set(SKIP_LEGACY_SESSION_ID, true);
    return this.read('configuration', { name: 'customer-auth' }, () =>
      this.api.get<unknown>('customer/auth-capabilities', { context }).pipe(
        map(customerAuthCapabilities),
        catchError((error: unknown) =>
          error instanceof HttpErrorResponse && error.status === 404
            ? this.api.get<Record<string, { value: number | string }>>('configs/web', { context })
                .pipe(map(legacyCustomerAuthCapabilities))
            : throwError(() => error),
        ),
      ),
    ).pipe(catchError(() => of(UNKNOWN_CUSTOMER_AUTH_CAPABILITIES)));
  }

}
