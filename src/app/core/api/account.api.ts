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
import { AreaLevel, ReferenceApi } from './reference.api';

export interface CustomerSession {
  id: number;
  surface: 'storefront' | 'platform';
  current: boolean;
  created_at: string;
  expires_at: string;
}

export interface CustomerDataExport {
  id: string;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'expired';
}

export interface CustomerGoogleLink {
  available: boolean;
  linked: boolean;
}

export interface CustomerGoogleLinkFlow {
  state: string;
  authorization_url: string;
}

const GOOGLE_LINK_PATH = 'me/social-links/google';

function authContactPath(channel: 'phone' | 'email', action: 'request' | 'confirm'): string {
  return ['auth', channel, 'change', action].join('/');
}

/**
 * `me/*` and `area/*` — profile, preferences, address book and the
 * country → state → city lookups the address forms cascade through.
 */
@Injectable({ providedIn: 'root' })
export class AccountApi {
  private readonly api = inject(ApiClient);
  private readonly reference = inject(ReferenceApi);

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

  deleteAccount(currentPassword: string): Observable<void> {
    return this.api.request<void>('DELETE', 'me/account', { body: { current_password: currentPassword } })
      .pipe(map(() => undefined));
  }

  logoutEverywhere(): Observable<void> {
    return this.api.delete<void>('auth/sessions').pipe(map(() => undefined));
  }

  sessions(page: number) {
    return this.api.list<CustomerSession>('auth/sessions', { params: { page } });
  }

  revokeSession(id: number) {
    return this.api.delete<{ current: boolean }>(`auth/sessions/${id}`);
  }

  requestContactChange(channel: 'phone' | 'email', destination: string, currentPassword: string) {
    return this.api.post<{ challenge_id: string }>(authContactPath(channel, 'request'), {
      [channel]: destination,
      current_password: currentPassword,
    });
  }

  confirmContactChange(channel: 'phone' | 'email', challengeId: string, code: string, currentPassword: string) {
    return this.api.post<void>(authContactPath(channel, 'confirm'), {
      challenge_id: challengeId,
      code,
      current_password: currentPassword,
    });
  }

  dataExport() {
    return this.api.get<CustomerDataExport | null>('me/data-export');
  }

  requestDataExport(currentPassword: string) {
    return this.api.post<CustomerDataExport>('me/data-export', { current_password: currentPassword });
  }

  downloadDataExport(id: string) {
    return this.api.getBlob(`me/data-export/${id}/download`);
  }

  googleLink() {
    return this.api.get<CustomerGoogleLink>(GOOGLE_LINK_PATH);
  }

  startGoogleLink(currentPassword: string) {
    return this.api.post<CustomerGoogleLinkFlow>(`${GOOGLE_LINK_PATH}/start`, { current_password: currentPassword });
  }

  confirmGoogleLink(state: string) {
    return this.api.post<void>(`${GOOGLE_LINK_PATH}/confirm`, { state });
  }

  unlinkGoogle(currentPassword: string) {
    return this.api.request<void>('DELETE', GOOGLE_LINK_PATH, { body: { current_password: currentPassword } });
  }

  proveDuplicateCase(caseId: number, survivingId: number, currentPassword: string) {
    return this.api.post<void>('me/duplicate-case-proof', {
      case_id: caseId,
      surviving_customer_id: survivingId,
      current_password: currentPassword,
    });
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
  area(level: AreaLevel, id: number): Observable<AreaEntry | undefined> {
    return this.reference.area(level, id);
  }
}
