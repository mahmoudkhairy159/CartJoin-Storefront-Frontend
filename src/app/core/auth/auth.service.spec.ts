import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { AuthService } from './auth.service';
import { SessionStore } from './session.store';
import { TokenStorage } from './token.storage';
import { ApiClient } from '@core/api/api-client.service';
import { GuestShoppingAccess } from '@core/api/guest-shopping-access.service';
import { CartStore } from '@core/state/cart.store';
import { ToastService } from '@core/notifications/toast.service';

describe('Customer session renewal', () => {
  let service: AuthService;
  let session: SessionStore;
  let storage: TokenStorage;
  let api: { post: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    localStorage.clear();
    api = { post: vi.fn(), get: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: api },
        { provide: GuestShoppingAccess, useValue: { merge: () => of(undefined) } },
        { provide: CartStore, useValue: { refresh: vi.fn() } },
        { provide: ToastService, useValue: { show: vi.fn() } },
      ],
    });
    service = TestBed.inject(AuthService);
    session = TestBed.inject(SessionStore);
    storage = TestBed.inject(TokenStorage);
  });
  const credential = () => ({
    token: 'old',
    sessionId: 'same-login',
    expiresAt: 1,
    refreshableUntil: Date.now() + 86400000,
  });
  it('shares concurrent refresh and honors backend minute-based expiry', () => {
    session.setCredential(credential());
    expect(session.isAuthenticated()).toBe(true);
    const response = new Subject<any>();
    api.post.mockReturnValue(response);
    let replies = 0;
    service.refresh().subscribe(() => replies++);
    service.refresh().subscribe(() => replies++);
    expect(api.post).toHaveBeenCalledTimes(1);
    response.next({ token: 'renewed', expires_in_minutes: 15, refresh_expires_in_minutes: 1440 });
    response.complete();
    expect(replies).toBe(2);
    expect(session.credential()?.sessionId).toBe('same-login');
    expect(session.credential()!.expiresAt - Date.now()).toBeLessThanOrEqual(900000);
    expect(session.credential()!.refreshableUntil! - Date.now()).toBeGreaterThan(86000000);
  });
  it('restores an expired access token through renewal before fetching the customer', () => {
    session.setCredential(credential());
    api.post.mockReturnValue(
      of({ token: 'renewed', expires_in_minutes: 60, refresh_expires_in_minutes: 1440 }),
    );
    api.get.mockReturnValue(of({ id: 7, name: 'Synthetic customer' }));
    service.restore().subscribe((customer) => expect(customer?.id).toBe(7));
    expect(api.post).toHaveBeenCalledWith('auth/token/refresh');
    expect(api.get).toHaveBeenCalledWith('me/get');
  });
  it('adopts same-session cross-tab renewal without rotating a revoked predecessor', () => {
    session.setCredential(credential());
    storage.write({ ...credential(), token: 'new', expiresAt: Date.now() + 60000 });
    service.refresh().subscribe();
    expect(session.credential()?.token).toBe('new');
    expect(api.post).not.toHaveBeenCalled();
  });
  it('rejects an account switch and preserves the other tab login', () => {
    session.setCredential(credential());
    storage.write({ ...credential(), token: 'other', sessionId: 'other-login' });
    let rejected = false;
    service.refresh().subscribe({
      error: () => {
        rejected = true;
        session.clear();
      },
    });
    expect(rejected).toBe(true);
    expect(storage.read()?.token).toBe('other');
    expect(api.post).not.toHaveBeenCalled();
  });
  it('does not resurrect a session logged out during renewal', () => {
    session.setCredential(credential());
    const response = new Subject<any>();
    api.post.mockReturnValue(response);
    let rejected = false;
    service.refresh().subscribe({ error: () => (rejected = true) });
    session.clear();
    response.next({ token: 'late', expires_in_minutes: 60 });
    response.complete();
    expect(rejected).toBe(true);
    expect(storage.read()).toBeNull();
    expect(session.credential()).toBeNull();
  });

  it('clears the in-memory buyer and invalidates requests when another tab signs out', () => {
    session.setCredential(credential());
    const original = session.generation();
    storage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: 'noor.storefront.session' }));
    expect(session.isAuthenticated()).toBe(false);
    expect(session.generation()).toBeGreaterThan(original);
  });
});
