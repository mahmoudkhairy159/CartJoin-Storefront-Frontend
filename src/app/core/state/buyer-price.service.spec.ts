import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';

import { CatalogApi } from '@core/api/catalog.api';
import { SessionCredential } from '@core/auth/auth.models';
import { SessionStore } from '@core/auth/session.store';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { TenantService } from '@core/tenant/tenant.service';
import { BuyerDisplayQuote } from '@domain/models/catalog.model';
import { BuyerPriceService } from './buyer-price.service';
import { CartStore } from './cart.store';

function displayQuote(variant: number, quantity = 1): BuyerDisplayQuote {
  return {
    variant_id: variant,
    quantity,
    payable_unit_amount: '37.50',
    payable_currency: 'EGP',
    display_unit_amount: null,
    display_currency: null,
    flash_applied: false,
    flash_ends_at: null,
    evaluated_at: '2026-11-19T12:00:00Z',
  };
}

describe('BuyerPriceService', () => {
  const credential = signal<SessionCredential | null>(null);
  const currencyId = signal<number | null>(null);
  const cart = signal<{ currency_id: number } | null>(null);
  const tenantId = signal('7');
  const catalog = {
    displayQuote:
      vi.fn<
        (variant: number, quantity: number, currency: number | null) => Subject<BuyerDisplayQuote>
      >(),
    displayQuotes: vi.fn((variants: number[]) => of(variants.map((id) => displayQuote(id)))),
  };

  beforeEach(() => {
    credential.set(null);
    currencyId.set(null);
    cart.set(null);
    tenantId.set('7');
    catalog.displayQuote.mockReset();
    catalog.displayQuotes.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: CatalogApi, useValue: catalog },
        { provide: SessionStore, useValue: { credential } },
        { provide: PreferencesStore, useValue: { currencyId } },
        { provide: CartStore, useValue: { cart } },
        { provide: TenantService, useValue: { tenantId } },
      ],
    });
  });

  it('immediately hides stale prices and cancels outdated requests after quantity, variant, currency, or identity changes', () => {
    const variant = signal(12);
    const quantity = signal(1);
    const first = new Subject<BuyerDisplayQuote>();
    const next = new Subject<BuyerDisplayQuote>();
    const latest = new Subject<BuyerDisplayQuote>();
    catalog.displayQuote
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(next)
      .mockReturnValue(latest);
    const price = TestBed.runInInjectionContext(() =>
      TestBed.inject(BuyerPriceService).watch(variant, { quantity }),
    );

    TestBed.tick();
    first.next(displayQuote(12));
    expect(price()?.variant_id).toBe(12);

    quantity.set(5);
    expect(price()).toBeNull();
    TestBed.tick();
    expect(first.observed).toBe(false);
    expect(catalog.displayQuote).toHaveBeenLastCalledWith(12, 5, null);

    variant.set(13);
    currencyId.set(3);
    credential.set({ token: 'new-shopper', expiresAt: Number.MAX_SAFE_INTEGER });
    next.next(displayQuote(12, 5));
    expect(price()).toBeNull();
    TestBed.tick();
    expect(next.observed).toBe(false);
    expect(catalog.displayQuote).toHaveBeenLastCalledWith(13, 5, 3);

    latest.next(displayQuote(13, 5));
    expect(price()?.quantity).toBe(5);
    credential.set(null);
    expect(price()).toBeNull();
  });

  it('batches item cards by variant and keeps batches inside the API limit', async () => {
    const variants = [...Array.from({ length: 51 }, (_, index) => index + 1), 1];
    const prices = TestBed.runInInjectionContext(() => {
      const service = TestBed.inject(BuyerPriceService);
      return variants.map((variant) => service.watch(signal(variant), { batch: true }));
    });
    TestBed.tick();
    await Promise.resolve();

    expect(catalog.displayQuotes).toHaveBeenCalledTimes(2);
    expect(catalog.displayQuotes.mock.calls[0]?.[0]).toHaveLength(50);
    expect(catalog.displayQuotes.mock.calls[1]?.[0]).toEqual([51]);
    expect(prices[0]?.()?.variant_id).toBe(1);
    expect(prices.at(-1)?.()?.variant_id).toBe(1);
  });

  it('leaves server rendering on public catalog data', () => {
    TestBed.overrideProvider(PLATFORM_ID, { useValue: 'server' });
    const price = TestBed.runInInjectionContext(() =>
      TestBed.inject(BuyerPriceService).watch(signal(12)),
    );
    TestBed.tick();
    expect(catalog.displayQuote).not.toHaveBeenCalled();
    expect(price()).toBeNull();
  });
});
