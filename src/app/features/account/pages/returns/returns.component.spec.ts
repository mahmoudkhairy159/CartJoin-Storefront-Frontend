import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { of, Subject, throwError } from 'rxjs';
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

  function setup(result: unknown, history = vi.fn().mockReturnValue(of({ items: [] }))) {
    const language = signal('en');
    const scope = signal<string | null>('buyer-one');
    const request = vi.fn((read: unknown) => read);
    const eligibility = vi.fn().mockReturnValue(of(result));
    TestBed.configureTestingModule({
      imports: [ReturnsComponent],
      providers: [
        provideRouter([]),
        provideTranslateService(),
        { provide: PreferencesStore, useValue: { language } },
        { provide: AccountStore, useValue: { request, scope } },
        { provide: ToastService, useValue: { show: vi.fn() } },
        {
          provide: OrdersApi,
          useValue: {
            invoices: () => of({ items: [{ orders: [{ id: 9, order_number: 'ABC' }] }] }),
            returns: history,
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
    return { fixture, root: fixture.nativeElement as HTMLElement, language, eligibility, scope, request };
  }

  function historyPage(page: number) {
    const records = Array.from({ length: 21 }, (_, index) => ({
      id: index + 1, return_number: 'RET-' + (index + 1), status: 1,
    }));
    return {
      items: records.slice((page - 1) * 20, page * 20),
      pagination: {
        current_page: page, last_page: 2, total: 21, per_page: 20,
        from: page === 1 ? 1 : 21, to: page === 1 ? 20 : 21,
      },
    };
  }

  it('pages all 21 returns, keeping the active page across language changes', () => {
    const first = of(historyPage(1));
    const history = vi.fn().mockReturnValueOnce(first).mockReturnValue(of(historyPage(2)));
    const { fixture, root, language, request } = setup(eligible, history);
    expect(request).toHaveBeenCalledWith(first);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(20);
    root.querySelector<HTMLButtonElement>('app-page-nav button:last-child')?.click();
    fixture.detectChanges();
    expect(history).toHaveBeenLastCalledWith({ page: 2, per_page: 20 });
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(root.querySelector('tbody a')?.textContent).toContain('RET-21');
    language.set('ar');
    fixture.detectChanges();
    expect(history).toHaveBeenCalledTimes(3);
    expect(history).toHaveBeenLastCalledWith({ page: 2, per_page: 20 });
    expect(root.querySelector<HTMLButtonElement>('app-page-nav button:last-child')?.disabled).toBe(true);
  });

  it('distinguishes a 503 from an empty history and retries the failed page', () => {
    const unavailable = throwError(() => ({ status: 503 }));
    const history = vi.fn().mockReturnValueOnce(unavailable).mockReturnValueOnce(of(historyPage(1)))
      .mockReturnValueOnce(unavailable).mockReturnValueOnce(of(historyPage(2)));
    const { fixture, root } = setup(eligible, history);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(englishCatalog.account.returnHistoryUnavailable);
    expect(root.textContent).not.toContain(englishCatalog.account.noReturnsTitle);
    root.querySelector<HTMLButtonElement>('button[data-retry-history]')?.click();
    fixture.detectChanges();
    expect(root.querySelector('tbody a')?.textContent).toContain('RET-1');
    root.querySelector<HTMLButtonElement>('app-page-nav button:last-child')?.click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('button[data-retry-history]')?.click();
    fixture.detectChanges();
    expect(history.mock.calls.map(([params]) => params.page)).toEqual([1, 1, 2, 2]);
    expect(root.querySelector('tbody a')?.textContent).toContain('RET-21');
    expect(root.querySelector('button[data-retry-history]')).toBeNull();
  });

  it('discards outstanding history on a scope change and restarts at page one', () => {
    const late = new Subject<ReturnType<typeof historyPage>>();
    const history = vi.fn().mockReturnValueOnce(of(historyPage(1))).mockReturnValueOnce(late)
      .mockReturnValueOnce(of({ items: [] }));
    const { fixture, root, scope } = setup(eligible, history);
    root.querySelector<HTMLButtonElement>('app-page-nav button:last-child')?.click();
    fixture.detectChanges();
    expect(late.observed).toBe(true);
    scope.set('buyer-two');
    fixture.detectChanges();
    expect(late.observed).toBe(false);
    late.next(historyPage(2));
    fixture.detectChanges();
    expect(history).toHaveBeenLastCalledWith({ page: 1, per_page: 20 });
    expect(root.textContent).toContain(englishCatalog.account.noReturnsTitle);
    expect(root.querySelector('tbody')).toBeNull();
  });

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
