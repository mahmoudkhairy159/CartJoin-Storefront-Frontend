import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { localeInterceptor } from '@core/interceptors/locale.interceptor';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { environment } from '@env/environment';
import { SILENT_BACKGROUND_REQUEST } from '@core/interceptors/api-request';
import { ShoppingMeasurementApi } from './shopping-measurement.api';
const scope = 'a'.repeat(64),
  token = 'b'.repeat(64);
const p = {
  scope_key: scope,
  enabled: true,
  notice_version: 1,
  notice: { en: 'Optional measurement', ar: 'قياس اختياري' },
  journey_seconds: 86400,
};
describe('Optional measurement capability API', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: { isAuthenticated: () => false } },
        { provide: TokenStorage, useValue: { readGuest: () => null } },
      ],
    });
    return {
      api: TestBed.inject(ShoppingMeasurementApi),
      http: TestBed.inject(HttpTestingController),
    };
  }
  const url = (suffix: string) =>
    environment.apiBaseUrl.replace(/\/$/, '') + '/storefront/measurement' + suffix;
  it('reads policy without minting identity or sending an old session header', () => {
    const { api, http } = setup();
    let value: unknown;
    api.policy().subscribe((x) => (value = x));
    const req = http.expectOne(url('/policy'));
    expect(req.request.headers.has('X-Shopping-Journey')).toBe(false);
    expect(req.request.headers.has('X-Session-Id')).toBe(false);
    expect(req.request.context.get(SILENT_BACKGROUND_REQUEST)).toBe(true);
    req.flush({ data: { ...p, customer_id: 123 } });
    expect(value).toEqual(p);
    http.verify();
  });
  it('admits only the notice version and reports a UUID display with the opaque capability', () => {
    const { api, http } = setup();
    api.admit(1).subscribe();
    const req = http.expectOne(url('/journeys'));
    expect(req.request.body).toEqual({ notice_version: 1 });
    const now = Date.now();
    req.flush({
      data: {
        token,
        choice: 'allowed',
        admitted_at: new Date(now).toISOString(),
        expires_at: new Date(now + 86400000).toISOString(),
        policy: p,
      },
    });
    api.view(7, '11111111-1111-4111-8111-111111111111', token).subscribe();
    const view = http.expectOne(url('/product-views/7'));
    expect(view.request.body).toEqual({ event_id: '11111111-1111-4111-8111-111111111111' });
    expect(view.request.headers.get('X-Shopping-Journey')).toBe(token);
    expect(view.request.context.get(SILENT_BACKGROUND_REQUEST)).toBe(true);
    view.flush({ data: { recorded: true, duplicate: false } });
    http.verify();
  });
  it('checks and revokes through current capability routes without putting tokens in URLs or bodies', () => {
    const { api, http } = setup();
    api.current(token).subscribe();
    const current = http.expectOne(url('/journeys/current'));
    expect(current.request.headers.get('X-Shopping-Journey')).toBe(token);
    current.flush({ data: { choice: 'allowed', status: 'active', policy: p } });
    api.revoke(token).subscribe();
    const revoke = http.expectOne(url('/journeys/current'));
    expect(revoke.request.method).toBe('DELETE');
    expect(revoke.request.body).toBeNull();
    revoke.flush({ data: { choice: 'off', policy: p } });
    http.verify();
  });
  it('uses an existing guest proof only for measurement operations and gives real JWT context priority', () => {
    const authenticated = { value: false };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: { isAuthenticated: () => authenticated.value } },
        {
          provide: TokenStorage,
          useValue: {
            readGuest: () => ({
              token: 'existing-guest-proof',
              expires_at: new Date(Date.now() + 60000).toISOString(),
            }),
          },
        },
      ],
    });
    const api = TestBed.inject(ShoppingMeasurementApi),
      http = TestBed.inject(HttpTestingController);
    api.policy().subscribe();
    const pol = http.expectOne(url('/policy'));
    expect(pol.request.headers.has('X-Guest-Token')).toBe(false);
    pol.flush({ data: p });
    api.view(7, '11111111-1111-4111-8111-111111111111', token).subscribe();
    const guest = http.expectOne(url('/product-views/7'));
    expect(guest.request.headers.get('X-Guest-Token')).toBe('existing-guest-proof');
    guest.flush({ data: { recorded: true, duplicate: false } });
    authenticated.value = true;
    api.current(token).subscribe();
    const current = http.expectOne(url('/journeys/current'));
    expect(current.request.headers.has('X-Guest-Token')).toBe(false);
    expect(current.request.headers.get('X-Shopping-Journey')).toBe(token);
    current.flush({ data: { choice: 'allowed', status: 'active', policy: p } });
    http.verify();
  });
  it('never mints or inherits the legacy global session on any measurement endpoint while preserving locale', () => {
    const prefs = {
      sessionId: vi.fn().mockReturnValue('legacy'),
      language: () => 'ar',
      currencyId: () => null,
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([localeInterceptor])),
        provideHttpClientTesting(),
        { provide: PreferencesStore, useValue: prefs },
        { provide: SessionStore, useValue: { isAuthenticated: () => false } },
        { provide: TokenStorage, useValue: { readGuest: () => null } },
      ],
    });
    const api = TestBed.inject(ShoppingMeasurementApi),
      http = TestBed.inject(HttpTestingController);
    const verify = (suffix: string, data: unknown) => {
      const r = http.expectOne(url(suffix));
      expect(r.request.headers.has('X-Session-Id')).toBe(false);
      expect(r.request.headers.get('Accept-Language')).toBe('ar');
      r.flush({ data });
    };
    api.policy().subscribe();
    verify('/policy', p);
    const now = Date.now();
    api.admit(1).subscribe();
    verify('/journeys', {
      policy: p,
      token,
      choice: 'allowed',
      admitted_at: new Date(now).toISOString(),
      expires_at: new Date(now + 86400000).toISOString(),
    });
    api.current(token).subscribe();
    verify('/journeys/current', { choice: 'allowed', status: 'active', policy: p });
    api.view(7, '11111111-1111-4111-8111-111111111111', token).subscribe();
    verify('/product-views/7', { recorded: true, duplicate: false });
    api.revoke(token).subscribe();
    verify('/journeys/current', { choice: 'off', policy: p });
    expect(prefs.sessionId).not.toHaveBeenCalled();
    TestBed.inject(HttpClient)
      .get(environment.apiBaseUrl.replace(/\/$/, '') + '/recommendations/recently-viewed')
      .subscribe();
    const existing = http.expectOne(
      environment.apiBaseUrl.replace(/\/$/, '') + '/recommendations/recently-viewed',
    );
    expect(existing.request.headers.get('X-Session-Id')).toBe('legacy');
    existing.flush({ data: [] });
    expect(prefs.sessionId).toHaveBeenCalledTimes(1);
    http.verify();
  });
});
