import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Observable, of, throwError } from 'rxjs';

import { CheckoutApi } from '@core/api/checkout.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { GuestShoppingAccess } from '@core/api/guest-shopping-access.service';
import { TenantService } from '@core/tenant/tenant.service';
import { InvoicePaymentAction, InvoicePaymentStatus } from '@domain/models/commerce.model';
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

  function setup(
    responses: Observable<InvoicePaymentStatus>[],
    authenticated = true,
    resumeResponse?: Observable<InvoicePaymentAction>,
  ): {
    fixture: ComponentFixture<PaymentReturnComponent>;
    calls: number[];
    resumes: { id: number; provider?: string }[];
  } {
    const calls: number[] = [];
    const resumes: { id: number; provider?: string }[] = [];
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
            resumeInvoicePayment: (id: number, provider?: string) => {
              resumes.push({ id, provider });
              return (
                resumeResponse ??
                of<InvoicePaymentAction>({
                  state: 'reconciling',
                  provider: 'paymob',
                  redirect_url: null,
                  proof_required: false,
                  proof_expires_at: null,
                  test_actions_available: false,
                  payment_id: 3,
                })
              );
            },
          },
        },
      ],
    });
    if (!authenticated) {
      TestBed.inject(TokenStorage).writeGuest({
        token: 'a'.repeat(64),
        expires_at: new Date(Date.now() + 60000).toISOString(),
      });
    }
    const fixture = TestBed.createComponent(PaymentReturnComponent);
    return { fixture, calls, resumes };
  }

  it('polls with the 2s, 3s, 5s backoff and stops when the mocked API reports paid', () => {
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

    // The mocked endpoint now reports a paid invoice: the next tick runs the
    // terminal logic and the schedule must end, not keep hammering.
    const api = TestBed.inject(OrdersApi) as unknown as {
      invoicePaymentStatus: (id: number) => Observable<InvoicePaymentStatus | undefined>;
    };
    api.invoicePaymentStatus = (id: number) => {
      calls.push(id);
      return of(paymentStatus({ invoice_status: 3, payment_status: 'paid' }));
    };
    vi.advanceTimersByTime(60000);
    fixture.detectChanges();
    expect(fixture.componentInstance.paid()).toBe(true);
    expect(calls).toHaveLength(6);
    vi.advanceTimersByTime(60000);
    expect(calls).toHaveLength(6);
  });

  it('keeps polling when the payment is paid but the invoice is not yet paid', () => {
    const { fixture, calls } = setup([of(paymentStatus({ payment_status: 'paid' }))]);
    fixture.detectChanges();

    // Distinct "payment received, updating invoice" state — not the paid page.
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.receivedTitle');
    expect(fixture.componentInstance.paid()).toBe(false);

    vi.advanceTimersByTime(30000);
    expect(calls.length).toBeGreaterThan(1);

    // Eventually the invoice catches up through the same endpoint.
    const api = TestBed.inject(OrdersApi) as unknown as {
      invoicePaymentStatus: (id: number) => Observable<InvoicePaymentStatus | undefined>;
    };
    api.invoicePaymentStatus = (id: number) => {
      calls.push(id);
      return of(paymentStatus({ invoice_status: 3, payment_status: 'paid' }));
    };
    vi.advanceTimersByTime(30000);
    fixture.detectChanges();
    expect(fixture.componentInstance.paid()).toBe(true);
    const stoppedAt = calls.length;
    vi.advanceTimersByTime(30000);
    expect(calls).toHaveLength(stoppedAt);
  });

  it('never polls past the two-minute window while the payment stays pending', () => {
    const { fixture, calls } = setup([]);
    fixture.detectChanges();

    // Initial fetch + ticks at 2s, 5s, 10s, then every 10s up to (and not
    // beyond) the 120s window: 13 ticks total, the last one at 110s.
    vi.advanceTimersByTime(130000);
    expect(calls).toHaveLength(14);
    expect(fixture.componentInstance.pollEnded()).toBe(true);

    vi.advanceTimersByTime(60000);
    expect(calls).toHaveLength(14);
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
    // can_retry true renders the resume control for a signed-in buyer.
    expect(fixture.nativeElement.querySelector('app-invoice-payment-action')).not.toBeNull();
  });

  it('hides the retry control when the server reports can_retry false', () => {
    const { fixture } = setup([of(paymentStatus({ payment_status: 'failed', can_retry: false }))]);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.failedTitle');
    expect(fixture.nativeElement.querySelector('app-invoice-payment-action')).toBeNull();
  });

  it.each([false, true])(
    'offers retry before a payment exists when eligible (signed in = %s)',
    (authenticated) => {
      const { fixture, resumes } = setup(
        [of(paymentStatus({ payment_status: null, can_retry: true }))],
        authenticated,
      );
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).not.toContain(
        'checkout.paymentReturn.confirmingBody',
      );
      expect(fixture.nativeElement.textContent).not.toContain('checkout.paymentReturn.failedBody');
      if (authenticated)
        expect(fixture.nativeElement.querySelector('app-invoice-payment-action')).toBeTruthy();
      else
        expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.retryPayment');
      expect(resumes).toHaveLength(0);
    },
  );

  it('explains manual review without offering another payment or automatic retries', () => {
    const { fixture, calls, resumes } = setup(
      [of(paymentStatus({ payment_status: 'review' }))],
      false,
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('checkoutRecovery.review');
    expect(fixture.nativeElement.textContent).not.toContain(
      'checkout.paymentReturn.confirmingBody',
    );
    expect(fixture.nativeElement.textContent).not.toContain('checkout.paymentReturn.retryPayment');
    vi.advanceTimersByTime(10000);
    expect(calls).toEqual([7]);
    expect(resumes).toHaveLength(0);
  });

  it('removes the old payment state on a guest proof change and rejects a late retry', () => {
    const { fixture, resumes } = setup(
      [of(paymentStatus({ payment_status: 'failed', can_retry: true }))],
      false,
    );
    fixture.detectChanges();
    const retry = fixture.nativeElement.querySelector('.ctas button') as HTMLButtonElement;
    TestBed.inject(TokenStorage).clearGuest();
    retry.click();
    expect(fixture.componentInstance.status()).toBeNull();
    expect(resumes).toHaveLength(0);
  });

  it('shows the expired variant for an expired payment', () => {
    const { fixture } = setup([of(paymentStatus({ payment_status: 'expired', can_retry: true }))]);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.expiredTitle');
    expect(fixture.nativeElement.textContent).not.toContain('checkout.paymentReturn.failedTitle');
  });

  it('shows an explicit refunded state', () => {
    const { fixture } = setup([of(paymentStatus({ payment_status: 'partial_refund' }))]);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.refundTitle');
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.partialRefundBody');
  });

  it('gives guests a working retry control wired to the guest resume endpoint', () => {
    const { fixture, calls, resumes } = setup(
      [
        of(paymentStatus({ payment_status: 'failed', can_retry: true })),
        of(paymentStatus({ payment_status: 'reconciling', can_retry: false })),
      ],
      false,
    );
    fixture.detectChanges();

    // No sign-in detour: the guest retries in place.
    expect(fixture.nativeElement.textContent).not.toContain('checkout.paymentReturn.signInToRetry');
    const button = fixture.nativeElement.querySelector('.ctas button') as HTMLButtonElement;
    expect(button?.textContent).toContain('checkout.paymentReturn.retryPayment');

    button.click();
    fixture.detectChanges();
    expect(resumes).toEqual([{ id: 7, provider: undefined }]);
    // The resume flipped the state: the status was re-fetched.
    expect(calls).toEqual([7, 7]);
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.title');
  });

  it('requires a new status check after an ambiguous guest retry', () => {
    const { fixture, resumes, calls } = setup(
      [
        of(paymentStatus({ payment_status: 'failed', can_retry: true })),
        of(paymentStatus({ payment_status: 'review', can_retry: false })),
      ],
      false,
      throwError(() => new Error('down')),
    );
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('.ctas button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(resumes).toHaveLength(1);
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.retryFailed');
    expect(fixture.nativeElement.textContent).not.toContain('checkout.paymentReturn.retryPayment');
    (fixture.nativeElement.querySelector('.ctas button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(resumes).toHaveLength(1);
    expect(calls).toEqual([7, 7]);
    expect(fixture.nativeElement.textContent).toContain('checkoutRecovery.review');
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

  async function resolve(access: GuestShoppingAccess, path: string) {
    return new Promise<{ path: string; headers: { get(name: string): string | null } }>((done) => {
      access.resolve(path).subscribe(done);
    });
  }

  it('routes guests to the guest variant with their token, like every invoice call', async () => {
    const access = accessFor(false);
    const resolved = await resolve(access, 'invoices/7/payment-status');
    expect(resolved.path).toBe('guest/invoices/7/payment-status');
    expect(resolved.headers.get('X-Guest-Token')).toBe('guest-token');
  });

  it('routes the guest retry to the guest resume-payment variant with the same header', async () => {
    const access = accessFor(false);
    const resolved = await resolve(access, 'invoices/7/resume-payment');
    expect(resolved.path).toBe('guest/invoices/7/resume-payment');
    expect(resolved.headers.get('X-Guest-Token')).toBe('guest-token');
  });

  it('keeps authenticated sessions on the user variant', async () => {
    const access = accessFor(true);
    const resolved = await resolve(access, 'invoices/7/payment-status');
    expect(resolved.path).toBe('invoices/7/payment-status');
    expect(resolved.headers.get('X-Guest-Token')).toBeNull();
  });
});
