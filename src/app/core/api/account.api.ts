import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import {
  AddressPayload,
  AreaEntry,
  Customer,
  CustomerAddress,
  UpdateProfilePayload,
} from '@domain/models/customer.model';
import { ApiClient } from './api-client.service';

/**
 * `me/*` and `area/*` — profile, preferences, address book and the
 * country → state → city lookups the address forms cascade through.
 */
@Injectable({ providedIn: 'root' })
export class AccountApi {
  private readonly api = inject(ApiClient);

  me(): Observable<Customer | undefined> {
    return this.api.get<Customer>('me/get');
  }

  updateProfile(payload: UpdateProfilePayload): Observable<Customer | undefined> {
    return this.api.post<Customer>('me/update', payload);
  }

  updateImage(file: File): Observable<Customer | undefined> {
    const body = new FormData();
    body.append('image', file);
    return this.api.post<Customer>('me/update-image', body);
  }

  updateLanguage(language: 'en' | 'ar'): Observable<Customer | undefined> {
    return this.api.post<Customer>('me/update-language', { language });
  }

  updatePreferences(preferences: {
    dark_mode?: boolean;
    currency_id?: number | null;
  }): Observable<Customer | undefined> {
    return this.api.post<Customer>('me/update-preferences', preferences);
  }

  deleteAccount(): Observable<void> {
    return this.api.delete<void>('me/account').pipe(map(() => undefined));
  }

  /* ---------- Address book ---------- */
  addresses(): Observable<CustomerAddress[]> {
    // The resource stores the street as one `address` string; surface it as
    // address_line_1 so every consumer (address book cards, checkout) reads
    // the same field.
    return this.api.list<CustomerAddress>('me/addresses').pipe(
      map((page) =>
        page.items.map((item) => ({
          ...item,
          address_line_1: item.address ?? item.address_line_1,
        })),
      ),
    );
  }

  createAddress(payload: AddressPayload): Observable<CustomerAddress | undefined> {
    return this.api.post<CustomerAddress>('me/addresses', payload);
  }

  updateAddress(
    id: number,
    payload: Partial<AddressPayload>,
  ): Observable<CustomerAddress | undefined> {
    return this.api.put<CustomerAddress>(`me/addresses/${id}`, payload);
  }

  deleteAddress(id: number): Observable<void> {
    return this.api.delete<void>(`me/addresses/${id}`).pipe(map(() => undefined));
  }

  setDefaultShipping(id: number): Observable<CustomerAddress | undefined> {
    return this.api.post<CustomerAddress>(`me/addresses/${id}/set-default-shipping`);
  }

  setDefaultBilling(id: number): Observable<CustomerAddress | undefined> {
    return this.api.post<CustomerAddress>(`me/addresses/${id}/set-default-billing`);
  }

  /* ---------- Areas (country → state → city) ---------- */
  countries(): Observable<AreaEntry[]> {
    // The Area index paginates at 15 and sorts name-descending — fetch the
    // whole catalogue and sort ascending, or the picker on an Egyptian
    // storefront never shows Egypt.
    return this.api
      .list<AreaEntry>('area/countries', { params: { per_page: 300 } })
      .pipe(map((page) => [...page.items].sort((a, b) => a.name.localeCompare(b.name))));
  }

  /** The backend filter key is `country_id` (snake_case, like every other list filter). */
  states(countryId: number): Observable<AreaEntry[]> {
    return this.api
      .list<AreaEntry>('area/states', { params: { country_id: countryId, per_page: 300 } })
      .pipe(map((page) => [...page.items].sort((a, b) => a.name.localeCompare(b.name))));
  }

  cities(stateId: number): Observable<AreaEntry[]> {
    return this.api
      .list<AreaEntry>('area/cities', { params: { state_id: stateId, per_page: 300 } })
      .pipe(map((page) => [...page.items].sort((a, b) => a.name.localeCompare(b.name))));
  }
}
