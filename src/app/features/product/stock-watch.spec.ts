import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { INLINE_REQUEST_ERRORS } from '@core/interceptors/api-request';
import { FeatureAccessStore, STOCK_WATCH_SUBSCRIBE } from '@core/state/feature-access.store';
import { environment } from '@env/environment';
import { createStockWatch } from './stock-watch';

describe('Product stock alerts', () => {
  const scope = signal<string | null>(null);
  const variant = signal<number | undefined>(undefined);
  const allowed = signal(true);
  const refreshAfterDenial = vi.fn();
  let http: HttpTestingController;
  let watch: ReturnType<typeof createStockWatch>;

  function request(method: string, id = 42) {
    const url = `${environment.apiBaseUrl}/storefront/stock-watches/${id}`;
    const req = http.expectOne({ method, url });
    expect(req.request.context.get(INLINE_REQUEST_ERRORS)).toBe(true);
    return req;
  }

  beforeEach(() => {
    scope.set('shop:buyer');
    variant.set(42);
    allowed.set(true);
    refreshAfterDenial.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FeatureAccessStore, useValue: { scope, isAvailable: allowed, refreshAfterDenial } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    watch = TestBed.runInInjectionContext(() => createStockWatch(variant));
  });

  afterEach(() => http.verify());

  it('skips guests and absent variants, and cancels stale reads', () => {
    scope.set(null);
    TestBed.tick();
    scope.set('shop:buyer');
    variant.set(undefined);
    TestBed.tick();
    expect(watch.disabled()).toBe(true);
    variant.set(42);
    TestBed.tick();
    const read = request('GET');
    scope.set(null);
    TestBed.tick();
    expect(read.cancelled).toBe(true);
    expect(watch.watching()).toBe(false);
  });

  it('retries the read after a failed or incomplete response and never replays a write', () => {
    TestBed.tick();
    request('GET').flush({}, { status: 500, statusText: 'Failed' });
    expect(watch.failed()).toBe(true);
    watch.activate();
    watch.activate();
    TestBed.tick();
    request('GET').flush({ data: {} });
    expect(watch.failed()).toBe(true);
    watch.activate();
    TestBed.tick();
    request('GET').flush({ data: { watching: false } });
    watch.activate();
    watch.activate();
    expect(watch.busy()).toBe(true);
    request('PUT').flush({}, { status: 500, statusText: 'Failed' });
    expect(watch.failed()).toBe(true);
    watch.activate();
    TestBed.tick();
    request('GET').flush({ data: { watching: true } });
    expect(watch.watching()).toBe(true);
  });

  it('allows cancellation despite a subscription restriction, then blocks a new alert', () => {
    allowed.set(false);
    TestBed.tick();
    request('GET').flush({ data: { watching: true } });
    expect(watch.disabled()).toBe(false);
    watch.activate();
    request('DELETE').flush({ data: { watching: false } });
    expect(watch.disabled()).toBe(true);
    watch.activate();
  });

  it.each(['GET', 'PUT', 'DELETE'])('recovers a stalled %s with a status check only', (method) => {
    vi.useFakeTimers();
    try {
      TestBed.tick();
      if (method !== 'GET') {
        request('GET').flush({ data: { watching: method === 'DELETE' } });
        watch.activate();
      }
      const stalled = request(method);
      expect(watch.busy()).toBe(true);
      vi.advanceTimersByTime(10_000);
      expect(stalled.cancelled).toBe(true);
      expect(watch.failed()).toBe(true);
      expect(watch.disabled()).toBe(false);
      watch.activate();
      TestBed.tick();
      request('GET').flush({ data: { watching: true } });
      expect(watch.watching()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('invalidates the stale subscription grant on a policy denial', () => {
    refreshAfterDenial.mockReturnValue(true);
    TestBed.tick();
    request('GET').flush({ data: { watching: false } });
    watch.activate();
    request('PUT').flush({ data: { feature: STOCK_WATCH_SUBSCRIBE } }, { status: 403, statusText: 'Denied' });
    expect(refreshAfterDenial).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }), STOCK_WATCH_SUBSCRIBE, 'shop:buyer');
    expect(watch.failed()).toBe(false);
    expect(watch.busy()).toBe(false);
  });

  it('keeps pending changes with their variant across switches and revisits', () => {
    TestBed.tick();
    request('GET').flush({ data: { watching: false } });
    watch.activate();
    const put = request('PUT');
    variant.set(99);
    TestBed.tick();
    request('GET', 99).flush({ data: { watching: true } });
    expect(watch.disabled()).toBe(false);
    watch.activate();
    const cancel = request('DELETE', 99);
    variant.set(42);
    TestBed.tick();
    expect(watch.disabled()).toBe(true);
    watch.activate();
    put.flush({ data: { watching: true } });
    cancel.flush({ data: { watching: false } });
    expect(watch.watching()).toBe(true);
    expect(watch.disabled()).toBe(false);
  });

  it('ignores an earlier customer’s mutation for the same variant', () => {
    TestBed.tick();
    request('GET').flush({ data: { watching: false } });
    watch.activate();
    const old = request('PUT');
    scope.set('another:buyer');
    TestBed.tick();
    request('GET').flush({ data: { watching: false } });
    old.flush({ data: { watching: true } });
    expect(watch.watching()).toBe(false);
    expect(watch.disabled()).toBe(false);
  });
});
