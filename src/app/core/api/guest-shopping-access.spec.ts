import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { TokenStorage } from '@core/auth/token.storage';
import { environment } from '@env/environment';
import { ApiClient } from './api-client.service';

const base = environment.apiBaseUrl.replace(/\/$/, '');
const stale = 'a'.repeat(64);
const fresh = 'b'.repeat(64);
const later = () => new Date(Date.now() + 86_400_000).toISOString();

describe('Guest basket with a rejected guest token', () => {
  let http: HttpTestingController;
  let api: ApiClient;
  let storage: TokenStorage;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(ApiClient);
    storage = TestBed.inject(TokenStorage);
    storage.writeGuest({ token: stale, expires_at: later() });
  });
  afterEach(() => http.verify());

  it('keeps a guest basket in memory when browser persistence is blocked', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Private browsing');
    });
    try {
      storage.writeGuest({ token: fresh, expires_at: later() });
      expect(storage.readGuest()?.token).toBe(fresh);
      storage.clearGuest();
      expect(storage.readGuest()).toBeNull();
    } finally {
      blocked.mockRestore();
    }
  });

  it('never mints a replacement proof on an invoice or claim lookup', () => {
    storage.clearGuest();
    api.get('invoices/14').subscribe({ error: () => undefined });
    api.post('guest/claim/request', { invoice_id: 14 }).subscribe({ error: () => undefined });
    http.expectNone(() => true);
  });

  it('does not replay an add into a replacement guest basket on an old 404', () => {
    const failed = vi.fn();
    api.post('cart/items', { variant_id: 7 }).subscribe({ error: failed });
    const rejected = http.expectOne(`${base}/guest/cart/items`);
    storage.writeGuest({ token: fresh, expires_at: later() });
    rejected.flush({}, { status: 404, statusText: 'Not Found' });
    http.expectNone(() => true);
    expect(failed).toHaveBeenCalledOnce();
  });

  it('never replaces new proof with a late guest bootstrap or sends its queued mutation', () => {
    storage.clearGuest();
    const failed = vi.fn();
    api.post('cart/items', { variant_id: 7 }).subscribe({ error: failed });
    const pending = http.expectOne(`${base}/guest/session`);
    storage.writeGuest({ token: fresh, expires_at: later() });
    pending.flush({ data: { token: stale, expires_at: later() } });
    expect(storage.readGuest()?.token).toBe(fresh);
    http.expectNone(() => true);
    expect(failed).toHaveBeenCalledOnce();
  });

  it('starts a fresh guest session and replays add-to-cart once', () => {
    let result: unknown;
    api.post('cart/items', { variant_id: 7, quantity: 1 }).subscribe((value) => (result = value));

    const rejected = http.expectOne(`${base}/guest/cart/items`);
    expect(rejected.request.headers.get('X-Guest-Token')).toBe(stale);
    rejected.flush({ message: 'Not found' }, { status: 404, statusText: 'Not Found' });

    http.expectOne(`${base}/guest/session`).flush({ data: { token: fresh, expires_at: later() } });

    const replay = http.expectOne(`${base}/guest/cart/items`);
    expect(replay.request.headers.get('X-Guest-Token')).toBe(fresh);
    replay.flush({ data: { item: { id: 1 } } }, { status: 201, statusText: 'Created' });

    expect(result).toEqual({ item: { id: 1 } });
    expect(storage.readGuest()?.token).toBe(fresh);
  });

  it('surfaces the 404 when the fresh session is rejected too', () => {
    let failed = false;
    api.post('cart/items', { variant_id: 7 }).subscribe({ error: () => (failed = true) });

    http.expectOne(`${base}/guest/cart/items`).flush({}, { status: 404, statusText: 'Not Found' });
    http.expectOne(`${base}/guest/session`).flush({ data: { token: fresh, expires_at: later() } });
    http.expectOne(`${base}/guest/cart/items`).flush({}, { status: 404, statusText: 'Not Found' });

    expect(failed).toBe(true);
    http.expectNone(`${base}/guest/session`);
  });

  it('never retries a line-item path that belongs to the original session', () => {
    let failed = false;
    api.put('cart/items/12', { quantity: 2 }).subscribe({ error: () => (failed = true) });

    http
      .expectOne(`${base}/guest/cart/items/12`)
      .flush({}, { status: 404, statusText: 'Not Found' });

    expect(failed).toBe(true);
    expect(storage.readGuest()?.token).toBe(stale);
    http.expectNone(`${base}/guest/session`);
  });
});
