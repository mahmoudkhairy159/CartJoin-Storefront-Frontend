import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Observable, of } from 'rxjs';

import { CheckoutApi } from '@core/api/checkout.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { GuestShoppingAccess } from '@core/api/guest-shopping-access.service';
import { TenantService } from '@core/tenant/tenant.service';
import { InvoicePaymentStatus } from '@domain/models/commerce.model';
import { paymentPollDelayMs } from '../../commerce-common/payment-polling';
import { PaymentReturnComponent } from './payment-return.component';

function paymentStatus(changes: Partial<InvoicePaymentStatus>): InvoicePaymentStatus {
  return {
    invoice_id: 7,
    invoice_status: 2,
    invoice_number: 'INV-207',
    payment_status: 'pending',
    amount_due: '850.00',
    currency_code: 'EGP',
    can_retry: false,
    retry_deadline: null,
    ...changes,
  };
}

describe('Payment return polling', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(responses: Observable<InvoicePaymentStatus>[], authenticated = true) {
    const calls: number[] = [];
    let index = 0;
    TestBed.configureTestingModule({
      imports: [PaymentReturnComponent],
      providers: [
        provideRouter([]),
        provideTranslateService(),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({ invoice: '7' }) } },
        },
        {
          provide: SessionStore,
          useValue: { isAuthenticated: signal(authenticated), generation: signal(1) },
        },
        { provide: CheckoutApi, useValue: {} },
        { provide: TenantService, useValue: { tenantId: signal('tenant') } },
        {
          provide: OrdersApi,
          useValue: {
            invoicePaymentStatus: (id: number) => {
              calls.push(id);
              return responses[index++] ?? of(paymentStatus({}));
            },
            invoicePaymentAction: () => of(undefined),
            resumeInvoicePayment: () => of(undefined),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(PaymentReturnComponent);
    return { fixture, calls };
  }

  it('polls with the 2s, 3s, 5s backoff and stops at a terminal state', () => {
    const { fixture, calls } = setup([of(paymentStatus({}))]);
    fixture.detectChanges();

    expect(calls).toEqual([7]);
    expect(paymentPollDelayMs(0)).toBe(2000);
    expect(paymentPollDelayMs(1)).toBe(3000);
    expect(paymentPollDelayMs(2)).toBe(5000);
    expect(paymentPollDelayMs(3)).toBe(10000);

    vi.advanceTimersByTime(2000);
    expect(calls).toEqual([7, 7]);
    vi.advanceTimersByTime(3000);
    expect(calls).toEqual([7, 7, 7]);
    vi.advanceTimersByTime(5000);
    expect(calls).toEqual([7, 7, 7, 7]);
    vi.advanceTimersByTime(10000);
    expect(calls).toEqual([7, 7, 7, 7, 7]);

    // The gateway reports paid: the schedule must end, not keep hammering.
    fixture.componentInstance.status.set(
      paymentStatus({ invoice_status: 3, payment_status: 'paid' }),
    );
    vi.advanceTimersByTime(60000);
    expect(calls).toHaveLength(5);
    expect(fixture.componentInstance.paid()).toBe(true);
  });

  it('never polls past the two-minute window while the payment stays pending', () => {
    const { fixture, calls } = setup([]);
    fixture.detectChanges();

    // Poll every 10s past the backoff, up to (and not beyond) the window.
    vi.advanceTimersByTime(130000);
    const total = calls.length;
    expect(total).toBeGreaterThan(10);
    expect(total).toBeLessThan(20);

    vi.advanceTimersByTime(60000);
    expect(calls).toHaveLength(total);
  });

  it('shows the retry entry points for a failed payment and never trusts the query string', () => {
    const { fixture } = setup([
      of(paymentStatus({ invoice_status: 2, payment_status: 'failed', can_retry: true })),
    ]);
    fixture.detectChanges();

    // No success copy even though the shopper arrived from the gateway.
    expect(fixture.nativeElement.textContent).not.toContain('checkout.paymentReturn.paidTitle');
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.failedTitle');
    // The server payload is the only proof — paid requires the endpoint to say so.
    expect(fixture.componentInstance.paid()).toBe(false);
  });

  it('rejects a non-numeric invoice query without calling the API', () => {
    TestBed.configureTestingModule({
      imports: [PaymentReturnComponent],
      providers: [
        provideRouter([]),
        provideTranslateService(),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({ invoice: 'paid=true&x' }) } },
        },
        {
          provide: SessionStore,
          useValue: { isAuthenticated: signal(true), generation: signal(1) },
        },
        { provide: CheckoutApi, useValue: {} },
        { provide: TenantService, useValue: { tenantId: signal('tenant') } },
        { provide: OrdersApi, useValue: { invoicePaymentStatus: () => of(undefined) } },
      ],
    });
    const fixture = TestBed.createComponent(PaymentReturnComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.state()).toBe('invalid');
  });
});

describe('Payment status endpoint variant choice', () => {
  function accessFor(authenticated: boolean): GuestShoppingAccess {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        {
          provide: SessionStore,
          useValue: { isAuthenticated: signal(authenticated) },
        },
        {
          provide: TokenStorage,
          useValue: { readGuest: () => ({ token: 'guest-token', expires_at: '2999-01-01' }) },
        },
      ],
    });
    return TestBed.inject(GuestShoppingAccess);
  }

  it('routes guests to the guest variant with their token, like every invoice call', async () => {
    const access = accessFor(false);
    const resolved = await new Promise<{
      path: string;
      headers: { get(name: string): string | null };
    }>((resolve) => {
      access.resolve('invoices/7/payment-status').subscribe(resolve);
    });
    expect(resolved.path).toBe('guest/invoices/7/payment-status');
    expect(resolved.headers.get('X-Guest-Token')).toBe('guest-token');
  });

  it('keeps authenticated sessions on the user variant', async () => {
    const access = accessFor(true);
    const resolved = await new Promise<{
      path: string;
      headers: { get(name: string): string | null };
    }>((resolve) => {
      access.resolve('invoices/7/payment-status').subscribe(resolve);
    });
    expect(resolved.path).toBe('invoices/7/payment-status');
    expect(resolved.headers.get('X-Guest-Token')).toBeNull();
  });
});
