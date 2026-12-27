import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';

import { ReferenceApi } from '@core/api/reference.api';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { Paginated } from '@core/models/paginated.model';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { Currency } from '@domain/models/customer.model';
import { FooterComponent } from './footer.component';

describe('Footer currency picker', () => {
  function render() {
    const currencyId = signal<number | null>(null);
    const requests: Subject<Paginated<Currency>>[] = [];
    const currencyPage = vi.fn((_page: number) => {
      const request = new Subject<Paginated<Currency>>();
      requests.push(request);
      return request;
    });
    const fixture = TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService({ lang: 'en' }),
        { provide: ReferenceApi, useValue: { currencyPage, currency: () => of(undefined) } },
        { provide: PreferencesStore, useValue: {
          language: () => 'en', currencyId, patch: (change: { currencyId: number | null }) => currencyId.set(change.currencyId),
        } },
        { provide: ShoppingMeasurementStore, useValue: { stopPending: () => false } },
        { provide: StorefrontSettingsStore, useValue: {
          siteName: () => 'Test', logoUrl: () => null, flashSalesAvailable: () => false, footerMenu: () => null,
          policies: () => null, design: () => null, settings: () => null,
        } },
      ],
    }).createComponent(FooterComponent);
    fixture.detectChanges();
    const button = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLButtonElement | null;
    const retry = () => button('[data-testid="footer-currency-retry"]');
    const storeDefault = () => button('[data-testid="footer-currency-default"]');
    function finish(page: number) {
      const code = page === 1 ? 'GBP' : 'JPY';
      const request = requests.at(-1)!;
      request.next({
        items: [{ id: page * 27, code, name: code, symbol: code }],
        pagination: { current_page: page, last_page: 2, per_page: 1, total: 2, from: page, to: page },
      });
      request.complete();
      fixture.detectChanges();
    }
    function fail() {
      requests.at(-1)!.error({ status: 500 });
      fixture.detectChanges();
    }
    return { fixture, currencyId, currencyPage, button, retry, storeDefault, finish, fail };
  }

  it('waits for visibility or keyboard focus before loading currencies, and only loads once', () => {
    let observe: (entries: { isIntersecting: boolean }[]) => void;
    const disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: typeof observe) { observe = callback; }
      observe() {}
      disconnect = disconnect;
    });
    try {
      const { fixture, currencyPage } = render();
      observe!([{ isIntersecting: false }]);
      fixture.detectChanges();
      expect(currencyPage).not.toHaveBeenCalled();
      fixture.nativeElement.dispatchEvent(new FocusEvent('focusin'));
      fixture.detectChanges();
      expect(currencyPage).toHaveBeenCalledExactlyOnceWith(1);
      observe!([{ isIntersecting: true }]);
      fixture.detectChanges();
      expect(disconnect).toHaveBeenCalledOnce();
      expect(currencyPage).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('offers a first-page retry even without any chips and prevents duplicate requests', () => {
    const { fixture, currencyPage, retry, finish, fail } = render();
    fail();
    expect(retry()).toBeTruthy();
    retry()!.click();
    retry()!.click();
    fixture.detectChanges();
    expect(currencyPage.mock.calls).toEqual([[1], [1]]);
    finish(1);
    expect(retry()).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('GBP');
  });

  it('keeps the previous choices on error and retries the failed page', () => {
    const { fixture, currencyPage, button, retry, finish, fail } = render();
    finish(1);
    button('.currencies [aria-expanded]')!.click();
    fixture.detectChanges();
    button('app-page-nav button:last-child')!.click();
    fixture.detectChanges();
    fail();
    expect(fixture.nativeElement.textContent).toContain('GBP');
    expect(button('app-page-nav button:last-child')).toBeNull();
    retry()!.click();
    fixture.detectChanges();
    expect(currencyPage.mock.calls).toEqual([[1], [2], [2]]);
    finish(2);
    expect(retry()).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('JPY');
  });

  it('marks the store default pressed for a null preference and clears a local override', () => {
    const { fixture, currencyId, button, storeDefault, finish } = render();
    finish(1);
    expect(storeDefault()?.getAttribute('aria-pressed')).toBe('true');
    button('.currencies [aria-pressed="false"]')!.click();
    fixture.detectChanges();
    expect(currencyId()).toBe(27);
    expect(storeDefault()?.getAttribute('aria-pressed')).toBe('false');
    storeDefault()!.click();
    fixture.detectChanges();
    expect(currencyId()).toBeNull();
    expect(storeDefault()?.getAttribute('aria-pressed')).toBe('true');
  });
});
