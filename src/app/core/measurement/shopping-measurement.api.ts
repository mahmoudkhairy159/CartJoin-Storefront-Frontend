import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { map } from 'rxjs';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { environment } from '@env/environment';
import { BannerPlacement } from '@domain/models/storefront.model';
import { SILENT_BACKGROUND_REQUEST, SKIP_LEGACY_SESSION_ID } from '@core/interceptors/api-request';
import { MeasurementCurrent, admission, policy } from './shopping-measurement.model';
/** Direct HTTP deliberately avoids ApiClient→GuestShoppingAccess lifecycle cycles. */
@Injectable({ providedIn: 'root' })
export class ShoppingMeasurementApi {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionStore);
  private readonly storage = inject(TokenStorage);
  private readonly base = environment.apiBaseUrl.replace(/\/$/, '') + '/storefront/measurement';
  private options(
    token?: string,
    identifyGuest = true,
  ): { context: HttpContext; headers: Record<string, string> } {
    const headers: Record<string, string> = token ? { 'X-Shopping-Journey': token } : {};
    const guest =
      identifyGuest && !this.session.isAuthenticated() ? this.storage.readGuest() : null;
    if (guest) headers['X-Guest-Token'] = guest.token;
    return {
      context: new HttpContext()
        .set(SILENT_BACKGROUND_REQUEST, true)
        .set(SKIP_LEGACY_SESSION_ID, true),
      headers,
    };
  }
  policy() {
    return this.http
      .get<{ data: unknown }>(this.base + '/policy', this.options(undefined, false))
      .pipe(map((r) => policy(r.data)));
  }
  admit(version: number, token?: string) {
    return this.http
      .post<{ data: unknown }>(
        this.base + '/journeys',
        { notice_version: version },
        this.options(token),
      )
      .pipe(map((r) => admission(r.data)));
  }
  current(token: string) {
    return this.http
      .get<{ data: MeasurementCurrent }>(this.base + '/journeys/current', this.options(token))
      .pipe(map((r) => ({ ...r.data, policy: policy(r.data.policy) })));
  }
  revoke(token: string) {
    return this.http
      .delete<{ data: { choice: 'off'; policy: unknown } }>(
        this.base + '/journeys/current',
        this.options(token),
      )
      .pipe(map((r) => policy(r.data.policy)));
  }
  view(product: number, event: string, token: string) {
    return this.http
      .post<{ data: { recorded: boolean; duplicate: boolean } }>(
        this.base + '/product-views/' + product,
        { event_id: event },
        this.options(token),
      )
      .pipe(map((r) => r.data));
  }

  searchClick(proof: string, productId: number, token: string) {
    return this.http.post(
      this.base + '/search-clicks',
      { proof, product_id: productId },
      { ...this.options(token), keepalive: true },
    );
  }

  bannerEvent(banner: number, placement: BannerPlacement, viewId: string, event: 'impression' | 'click', token: string) {
    return this.http.post(
      this.base + '/banner-events/' + banner,
      { placement, view_id: viewId, event },
      { ...this.options(token), keepalive: true },
    );
  }
}
