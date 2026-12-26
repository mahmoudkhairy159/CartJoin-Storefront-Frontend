import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import englishCatalog from '../../../../../../public/i18n/en.json';
import arabicCatalog from '../../../../../../public/i18n/ar.json';
import { OrdersApi } from '@core/api/orders.api';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { ToastService } from '@core/notifications/toast.service';
import { AccountStore } from '../../account.store';
import { ReturnsComponent } from './returns.component';

describe('Return eligibility', () => {
  const expires = '2026-12-31T23:59:59+02:00';
  const line = { order_item_id: 123, eligible: true, returnable_quantity: 1 };
  const eligible = { eligible: true, reasons: [], expires_at: expires, window_days: 14, lines: [line] };

  function setup(result: unknown) {
    const language = signal('en');
    const eligibility = vi.fn().mockReturnValue(of(result));
    TestBed.configureTestingModule({
      imports: [ReturnsComponent],
      providers: [
        provideRouter([]),
        provideTranslateService(),
        { provide: PreferencesStore, useValue: { language } },
        { provide: AccountStore, useValue: { request: (request: unknown) => request } },
        { provide: ToastService, useValue: { show: vi.fn() } },
        {
          provide: OrdersApi,
          useValue: {
            invoices: () => of({ items: [{ orders: [{ id: 9, order_number: 'ABC' }] }] }),
            returns: () => of({ items: [] }),
            returnEligibility: eligibility,
          },
        },
      ],
    });
    const translations = TestBed.inject(TranslateService);
    translations.setTranslation('en', englishCatalog);
    translations.setTranslation('ar', arabicCatalog);
    translations.use('en');
    const fixture = TestBed.createComponent(ReturnsComponent);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement, language, eligibility };
  }

  it('displays the actual deadline in both languages without rounding it to a day count', () => {
    const { root, language, fixture } = setup(eligible);
    expect(root.querySelector('time')?.getAttribute('datetime')).toBe(expires);
    const english = root.querySelector('time')?.textContent;
    expect(english).toContain(fixture.componentInstance.deadline()!.formatted);
    expect(fixture.componentInstance.deadline()!.formatted).toContain('2026');
    language.set('ar');
    TestBed.inject(TranslateService).use('ar');
    fixture.detectChanges();
    expect(root.querySelector('time')?.textContent).toContain(fixture.componentInstance.deadline()!.formatted);
    expect(root.querySelector('time')?.textContent).not.toBe(english);
  });

  it('offers eligible units when only part of an order can be returned', () => {
    const blocked = { ...line, order_item_id: 456, eligible: false, reason: 'product_not_returnable' };
    const { root, fixture } = setup({ ...eligible, eligible: false, lines: [blocked, line] });
    expect(root.querySelectorAll('input[type=checkbox]')).toHaveLength(1);
    expect(fixture.componentInstance.selectedLines()).toEqual([{ order_item_id: 123, quantity: 1 }]);
  });

  it('blocks every unit for an order-wide denial, even when line quantities remain', () => {
    const { fixture, root } = setup({ ...eligible, eligible: false, reasons: ['order_not_paid'] });
    expect(root.querySelector('time')).toBeNull();
    expect(fixture.componentInstance.selectedLines()).toEqual([]);
  });

  it('recovers after a failed lookup and suppresses invalid timestamps', () => {
    const { root, fixture, eligibility } = setup({ ...eligible, expires_at: 'invalid' });
    expect(root.querySelector('time')).toBeNull();
    eligibility.mockReturnValueOnce(throwError(() => new Error('timeout')));
    fixture.componentInstance.pickOrder(9);
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(englishCatalog.account.eligibilityUnavailable);
    root.querySelector<HTMLButtonElement>('button[data-retry-eligibility]')?.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedLines()).toHaveLength(1);
  });
});
