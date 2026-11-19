import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { SessionStore } from '@core/auth/session.store';
import { ShoppingMeasurementApi } from './shopping-measurement.api';
import { ShoppingMeasurementStore } from './shopping-measurement.store';
import { ShoppingMeasurementStorage } from './shopping-measurement.storage';
import { MeasurementPolicy, MeasurementAdmission } from './shopping-measurement.model';
const p: MeasurementPolicy = {
  scope_key: 'a'.repeat(64),
  enabled: true,
  notice_version: 1,
  notice: { en: 'Notice', ar: 'إشعار' },
  journey_seconds: 86400,
};
function admitted(): MeasurementAdmission {
  const now = Date.now();
  return {
    token: 'b'.repeat(64),
    admitted_at: new Date(now).toISOString(),
    expires_at: new Date(now + 86400000).toISOString(),
    policy: p,
    choice: 'allowed',
  };
}
describe('Tenant-specific optional measurement lifecycle', () => {
  function setup(overrides = {}) {
    const credential = signal<{ sessionId: string } | null>(null);
    const api = {
      policy: vi.fn().mockReturnValue(of(p)),
      admit: vi.fn().mockReturnValue(of(admitted())),
      current: vi.fn().mockReturnValue(of({ policy: p, choice: 'allowed', status: 'active' })),
      revoke: vi.fn().mockReturnValue(of(p)),
      view: vi.fn().mockReturnValue(of({ recorded: true, duplicate: false })),
      ...overrides,
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ShoppingMeasurementApi, useValue: api },
        { provide: SessionStore, useValue: { credential: credential.asReadonly() } },
      ],
    });
    const store = TestBed.inject(ShoppingMeasurementStore);
    TestBed.tick();
    return { store, api, credential, storage: TestBed.inject(ShoppingMeasurementStorage) };
  }
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  it('never admits or records by default, even when old cookie-all and session preferences exist', () => {
    localStorage.setItem(
      'noor.storefront.prefs',
      JSON.stringify({ cookieConsent: 'all', sessionId: 'legacy' }),
    );
    const { store, api } = setup();
    store.showProduct(7);
    store.load();
    expect(store.choice()).toBe('off');
    expect(api.admit).not.toHaveBeenCalled();
    expect(api.view).not.toHaveBeenCalled();
    expect(store.headers()).toEqual({});
  });
  it('requires explicit current-version permission, then reports only a currently displayed product', () => {
    const { store, api } = setup();
    store.load();
    store.allow();
    expect(api.admit).toHaveBeenCalledWith(1);
    expect(api.view).not.toHaveBeenCalled();
    store.showProduct(7);
    expect(api.view).toHaveBeenCalledTimes(1);
    expect(api.view.mock.calls[0]![0]).toBe(7);
    expect(api.view.mock.calls[0]![1]).toMatch(/^[0-9a-f-]{36}$/);
    expect(store.headers()).toEqual({ 'X-Shopping-Journey': 'b'.repeat(64) });
    store.showProduct(7);
    expect(api.view).toHaveBeenCalledTimes(1);
  });
  it('withdraws immediately and ignores a late admission result', () => {
    const pending = new Subject<MeasurementAdmission>();
    const { store, api } = setup({ admit: vi.fn().mockReturnValue(pending) });
    store.load();
    store.showProduct(7);
    store.allow();
    store.withdraw();
    pending.next(admitted());
    expect(store.choice()).toBe('off');
    expect(store.headers()).toEqual({});
    expect(api.view).not.toHaveBeenCalled();
  });
  it('stops future headers and revokes after withdrawal without clearing other tenant choices', () => {
    const { store, api, storage } = setup();
    const other = { ...p, scope_key: 'c'.repeat(64) };
    storage.choose(other, 'allowed');
    store.load();
    store.allow();
    store.withdraw();
    expect(api.revoke).toHaveBeenCalledWith('b'.repeat(64));
    expect(store.headers()).toEqual({});
    expect(storage.choice(other)).toBe('allowed');
    store.showProduct(8);
    expect(api.view).not.toHaveBeenCalled();
  });
  it('does not auto-grant a changed notice version and never measures when the tenant disables availability', () => {
    const { store, api } = setup();
    store.load();
    store.allow();
    api.policy.mockReturnValue(of({ ...p, notice_version: 2 }));
    store.refresh();
    expect(store.choice()).toBe('off');
    expect(store.headers()).toEqual({});
    expect(api.admit).toHaveBeenCalledTimes(1);
    api.policy.mockReturnValue(of({ ...p, enabled: false, notice_version: 3 }));
    store.refresh();
    store.allow();
    expect(api.admit).toHaveBeenCalledTimes(1);
  });
  it('treats unavailable optional APIs as measurement unavailable, keeping commerce headers empty', () => {
    const { store } = setup({
      policy: vi.fn().mockReturnValue(throwError(() => Error('unavailable'))),
    });
    store.load();
    store.showProduct(7);
    store.allow();
    expect(store.unavailable()).toBe(true);
    expect(store.headers()).toEqual({});
  });
  it('clears a journey on an unverified account switch instead of transferring it', () => {
    const { store, credential } = setup();
    store.load();
    store.allow();
    credential.set({ sessionId: 'another-buyer' });
    TestBed.tick();
    expect(store.headers()).toEqual({});
  });
  it('retains a guest capability provisionally only for a real merge and validates it before reuse', () => {
    const pending = new Subject<any>();
    const { store, api, credential } = setup({ current: vi.fn().mockReturnValue(pending) });
    store.load();
    store.allow();
    credential.set({ sessionId: 'verified-buyer' });
    expect(store.prepareVerifiedMerge()).toEqual({ 'X-Shopping-Journey': 'b'.repeat(64) });
    TestBed.tick();
    expect(store.headers()).toEqual({});
    store.completeVerifiedMerge().subscribe();
    pending.next({ policy: p, choice: 'allowed', status: 'active' });
    expect(store.headers()).toEqual({ 'X-Shopping-Journey': 'b'.repeat(64) });
    credential.set({ sessionId: 'different-buyer' });
    TestBed.tick();
    expect(store.headers()).toEqual({});
  });
  it('drops a failed or context-changed merge capability without affecting the business operation', () => {
    const { store, credential } = setup({
      current: vi.fn().mockReturnValue(of({ policy: p, choice: 'off', status: 'context_changed' })),
    });
    store.load();
    store.allow();
    credential.set({ sessionId: 'verified-buyer' });
    store.prepareVerifiedMerge();
    let completed = false;
    store.completeVerifiedMerge().subscribe(() => (completed = true));
    expect(completed).toBe(true);
    expect(store.headers()).toEqual({});
  });
  it('keys choices by opaque tenant and notice version and defaults unknown/expired capabilities to off', () => {
    const { storage } = setup();
    storage.choose(p, 'allowed');
    expect(storage.choice({ ...p, notice_version: 2 })).toBe('off');
    expect(storage.choice({ ...p, scope_key: 'c'.repeat(64) })).toBe('off');
    const r = admitted();
    storage.save(p, {
      ...r,
      scope_key: p.scope_key,
      notice_version: 1,
      context: 'guest',
      expires_at: new Date(Date.now() - 1).toISOString(),
    });
    expect(storage.read(p)).toBeNull();
  });
  it('cancels a pending guest admission on account change before it can be mislabeled as the new buyer', () => {
    const pending = new Subject<MeasurementAdmission>();
    const { store, api, credential } = setup({ admit: vi.fn().mockReturnValue(pending) });
    store.load();
    store.showProduct(7);
    store.allow();
    credential.set({ sessionId: 'new-buyer' });
    TestBed.tick();
    pending.next(admitted());
    expect(store.headers()).toEqual({});
    expect(api.view).not.toHaveBeenCalled();
  });
  it('notifies the server of logout while immediately dropping local measurement', () => {
    const { store, api, credential } = setup();
    credential.set({ sessionId: 'buyer' });
    TestBed.tick();
    store.load();
    store.allow();
    credential.set(null);
    TestBed.tick();
    expect(store.headers()).toEqual({});
    expect(api.revoke).toHaveBeenCalledWith('b'.repeat(64));
  });
  it('does not silently carry permission to a changed notice version', () => {
    const { store, api } = setup();
    store.load();
    store.allow();
    api.policy.mockReturnValue(of({ ...p, notice_version: 2 }));
    store.refresh();
    expect(store.choice()).toBe('off');
    expect(store.headers()).toEqual({});
    expect(api.admit).toHaveBeenCalledTimes(1);
  });
  it('retains verified OTP claim only in a non-collecting slot until a real JWT confirms the same capability', () => {
    const pending = new Subject<any>();
    const { store, api, credential } = setup({ current: vi.fn().mockReturnValue(pending) });
    store.load();
    store.allow();
    store.completeClaim();
    store.showProduct(7);
    expect(store.headers()).toEqual({});
    expect(api.current).not.toHaveBeenCalled();
    expect(api.view).not.toHaveBeenCalled();
    credential.set({ sessionId: 'claimed-buyer' });
    TestBed.tick();
    expect(api.current).toHaveBeenCalledWith('b'.repeat(64));
    expect(store.headers()).toEqual({});
    pending.next({ policy: p, choice: 'allowed', status: 'active' });
    expect(store.headers()).toEqual({ 'X-Shopping-Journey': 'b'.repeat(64) });
  });
  it('can withdraw a pending claim and rejects a different later signed-in buyer', () => {
    const { store, api, credential } = setup({
      current: vi.fn().mockReturnValue(of({ policy: p, choice: 'off', status: 'context_changed' })),
    });
    store.load();
    store.allow();
    store.completeClaim();
    credential.set({ sessionId: 'wrong-buyer' });
    TestBed.tick();
    expect(store.headers()).toEqual({});
    expect(api.revoke).toHaveBeenCalledWith('b'.repeat(64));
  });
  it('keeps a failed stop pending while local collection is immediately off, and retries after reload without opt-in', () => {
    let first = setup({ revoke: vi.fn().mockReturnValue(throwError(() => Error('offline'))) });
    first.store.load();
    first.store.allow();
    first.store.withdraw();
    expect(first.store.headers()).toEqual({});
    expect(first.store.choice()).toBe('off');
    expect(first.store.stopPending()).toBe(true);
    first.store.allow();
    expect(first.api.admit).toHaveBeenCalledTimes(1);
    TestBed.resetTestingModule();
    const next = setup({
      revoke: vi.fn().mockReturnValue(throwError(() => Error('still offline'))),
    });
    next.store.load();
    expect(next.store.stopPending()).toBe(true);
    expect(next.store.choice()).toBe('off');
    expect(next.api.admit).not.toHaveBeenCalled();
    next.api.revoke.mockReturnValue(of(p));
    next.store.retryStops();
    expect(next.store.stopPending()).toBe(false);
    expect(next.storage.pendingStops(p.scope_key)).toEqual([]);
    expect(next.store.choice()).toBe('off');
  });
  it('never replays another tenant pending stop when a different store policy loads', () => {
    const first = setup({ revoke: vi.fn().mockReturnValue(throwError(() => Error('offline'))) });
    first.store.load();
    first.store.allow();
    first.store.withdraw();
    TestBed.resetTestingModule();
    const other = { ...p, scope_key: 'c'.repeat(64) };
    const next = setup({ policy: vi.fn().mockReturnValue(of(other)) });
    next.store.load();
    expect(next.api.revoke).not.toHaveBeenCalled();
    expect(next.store.stopPending()).toBe(false);
    expect(next.storage.pendingStops(p.scope_key)).toHaveLength(1);
  });
  it('clears pending stops only after their bounded capability expiry without renewing collection', () => {
    vi.useFakeTimers();
    try {
      const { store, api } = setup({
        revoke: vi.fn().mockReturnValue(throwError(() => Error('offline'))),
      });
      store.load();
      store.allow();
      store.withdraw();
      expect(store.stopPending()).toBe(true);
      vi.advanceTimersByTime(86400001);
      expect(store.stopPending()).toBe(false);
      expect(store.choice()).toBe('off');
      expect(api.admit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it('withdraws a non-collecting pending OTP claim without requiring a JWT', () => {
    const { store, api, credential } = setup();
    store.load();
    store.allow();
    store.completeClaim();
    store.withdraw();
    credential.set({ sessionId: 'later-buyer' });
    TestBed.tick();
    expect(api.revoke).toHaveBeenCalledWith('b'.repeat(64));
    expect(api.current).not.toHaveBeenCalled();
    expect(store.headers()).toEqual({});
    expect(store.choice()).toBe('off');
  });
  it('rechecks the resolved store before retrying a stop instead of replaying a cached-scope token', () => {
    const { store, api, storage } = setup({
      revoke: vi.fn().mockReturnValue(throwError(() => Error('offline'))),
    });
    store.load();
    store.allow();
    store.withdraw();
    const calls = api.revoke.mock.calls.length;
    api.policy.mockReturnValue(of({ ...p, scope_key: 'c'.repeat(64) }));
    store.retryStops();
    expect(api.revoke).toHaveBeenCalledTimes(calls);
    expect(storage.pendingStops(p.scope_key)).toHaveLength(1);
  });
  it('does not mint a replacement journey before reactive cleanup observes an account switch', () => {
    const { store, api, credential } = setup();
    store.load();
    store.allow();
    credential.set({ sessionId: 'next-buyer' });
    store.showProduct(7);
    expect(api.admit).toHaveBeenCalledTimes(1);
    expect(store.headers()).toEqual({});
    TestBed.tick();
    expect(api.revoke).toHaveBeenCalledWith('b'.repeat(64));
  });
  it('validates the original server24h horizon despite browser clocks behind or forward, without extending expiry', () => {
    vi.useFakeTimers();
    try {
      const serverAdmission = Date.UTC(2026, 10, 19, 12),
        expiry = new Date(serverAdmission + 86400000).toISOString();
      const { storage } = setup();
      for (const offset of [-300000, 300000]) {
        vi.setSystemTime(serverAdmission + offset);
        const value = {
          token: (offset < 0 ? 'd' : 'e').repeat(64),
          admitted_at: new Date(serverAdmission).toISOString(),
          expires_at: expiry,
          scope_key: p.scope_key,
          notice_version: 1,
          context: 'guest',
        };
        storage.queueStop(value);
        const pending = storage.pendingStops(p.scope_key).find((v) => v.token === value.token);
        expect(pending?.expires_at).toBe(expiry);
        expect(pending?.admitted_at).toBe(value.admitted_at);
      }
      vi.setSystemTime(serverAdmission + 86400001);
      expect(storage.pendingStops(p.scope_key)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
