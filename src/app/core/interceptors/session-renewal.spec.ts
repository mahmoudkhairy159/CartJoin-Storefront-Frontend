import { GuestShoppingAccess } from '@core/api/guest-shopping-access.service';
import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { environment } from '@env/environment';
import { authTokenInterceptor } from './auth-token.interceptor';
import { errorInterceptor } from './error.interceptor';

describe('Customer expired-token requests', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let session: SessionStore;
  let auth: { refresh: ReturnType<typeof vi.fn> };
  const url = environment.apiBaseUrl.replace(/\/$/, '') + '/me/get';
  beforeEach(() => {
    localStorage.clear();
    auth = { refresh: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'auth/sign-in', children: [] }]),
        provideHttpClient(withInterceptors([authTokenInterceptor, errorInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
        { provide: ToastService, useValue: { show: vi.fn() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    session = TestBed.inject(SessionStore);
    session.setCredential({
      token: 'expired',
      expiresAt: 1,
      refreshableUntil: Date.now() + 86400000,
      sessionId: 'login',
    });
  });
  afterEach(() => http.verify());
  it('keeps a renewable expired login on the authenticated basket path', () => {
    let path = '';
    TestBed.inject(GuestShoppingAccess)
      .resolve('cart/items')
      .subscribe((access) => (path = access.path));
    expect(path).toBe('cart/items');
    http.expectNone(environment.apiBaseUrl + '/guest/session');
  });

  it('renews an expired access token and replays with the new bearer once', () => {
    auth.refresh.mockImplementation(() => {
      session.setCredential({
        token: 'renewed',
        expiresAt: Date.now() + 60000,
        sessionId: 'login',
      });
      return of(undefined);
    });
    let result: unknown;
    client.get(url).subscribe((value) => (result = value));
    const original = http.expectOne(url);
    expect(original.request.headers.get('Authorization')).toBe('Bearer expired');
    original.flush({}, { status: 401, statusText: 'Unauthorized' });
    const replay = http.expectOne(url);
    expect(replay.request.headers.get('Authorization')).toBe('Bearer renewed');
    replay.flush({ data: { id: 7 } });
    expect(auth.refresh).toHaveBeenCalledOnce();
    expect(result).toEqual({ data: { id: 7 } });
  });
  it('ends an unusable session without a replay loop', () => {
    auth.refresh.mockReturnValue(throwError(() => new Error('Revoked')));
    client.get(url).subscribe({ error: () => undefined });
    http.expectOne(url).flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(auth.refresh).toHaveBeenCalledOnce();
    expect(session.credential()).toBeNull();
    http.expectNone(url);
  });
  it('does not renew a public login failure', () => {
    const login = environment.apiBaseUrl.replace(/\/$/, '') + '/auth/login';
    client.post(login, {}).subscribe({ error: () => undefined });
    http.expectOne(login).flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(auth.refresh).not.toHaveBeenCalled();
  });
});
