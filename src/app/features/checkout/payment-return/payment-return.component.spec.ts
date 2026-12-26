import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';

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
    selectInvoice: (invoice: string) => void;
  } {
    const queryParamMap = new BehaviorSubject(convertToParamMap({ invoice: '7' }));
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
          useValue: { queryParamMap, snapshot: { queryParamMap: queryParamMap.value } },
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
            invoicePaymentAction: () =>
              of<InvoicePaymentAction>({
                state: 'ready',
                provider: 'paymob',
                redirect_url: null,
                proof_required: false,
                payment_id: 3,
              }),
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
    return {
      fixture,
      calls,
      resumes,
      selectInvoice: (invoice) => queryParamMap.next(convertToParamMap({ invoice })),
    };
  }

  it('cancels the previous invoice check when the route selects another purchase', () => {
    const previous = new Subject<InvoicePaymentStatus>();
    const { fixture, calls, selectInvoice } = setup([
      previous,
      of(paymentStatus({ invoice_id: 8, invoice_number: 'INV-208', invoice_status: '3' })),
    ]);
    TestBed.tick();
    selectInvoice('8');
    TestBed.tick();
    expect(previous.observed).toBe(false);
    expect(fixture.nativeElement.querySelector('a')?.getAttribute('href')).toBe(
      '/account/invoices/8',
    );
    selectInvoice('8a');
    TestBed.tick();
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.unknownInvoice');
    expect(fixture.componentInstance.status()).toBeNull();
    vi.advanceTimersByTime(10000);
    expect(calls).toEqual([7, 8]);
  });

  it('shows a recoverable error for a response belonging to another invoice', () => {
    const { fixture, resumes } = setup([of(paymentStatus({ invoice_id: 9, can_retry: true }))]);
    TestBed.tick();
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.loadFailed');
    expect(fixture.componentInstance.status()).toBeNull();
    expect(resumes).toHaveLength(0);
  });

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

  it.each([
    ['3', 'paidTitle'],
    ['5', 'closedTitle'],
    ['6', 'closedTitle'],
    ['7', 'closedTitle'],
  ])('stops at Laravel invoice_status %s and shows %s', (invoice_status, title) => {
    const { fixture, calls } = setup([
      of(paymentStatus({ invoice_status, payment_status: invoice_status === '3' ? 'paid' : null })),
    ]);
    TestBed.tick();

    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.' + title);
    vi.advanceTimersByTime(10000);
    expect(calls).toEqual([7]);
  });

  it('keeps a captured payment separate from a partially paid invoice', () => {
    const { fixture, calls } = setup([
      of(paymentStatus({ invoice_status: '4', payment_status: 4 })),
      of(paymentStatus({ invoice_status: 'PAID', payment_status: 'paid' })),
    ]);
    TestBed.tick();
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.receivedTitle');
    vi.advanceTimersByTime(2000);
    TestBed.tick();
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.paidTitle');
    expect(calls).toEqual([7, 7]);
  });

  it('never polls past the two-minute window while the payment stays pending', () => {
    const { fixture, calls } = setup([]);
    fixture.detectChanges();

    // Initial fetch + ticks at 2s, 5s, 10s, then every 10s up to (and not
    // beyond) the 120s window: 13 ticks total, the last one at 110s.
    vi.advanceTimersByTime(130000);
    expect(calls).toHaveLength(14);
    expect(fixture.componentInstance.pollEnded()).toBe(true);
    TestBed.tick();
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.stillPending');
    expect(fixture.nativeElement.textContent).not.toContain(
      'checkout.paymentReturn.confirmingBody',
    );

    vi.advanceTimersByTime(60000);
    expect(calls).toHaveLength(14);
  });

  it('keeps the receipt visible when automatic invoice checks expire before numbering', () => {
    const captured = of(paymentStatus({ invoice_number: null, payment_status: 'paid' }));
    const { fixture } = setup(Array(14).fill(captured));
    TestBed.tick();
    expect(fixture.nativeElement.textContent).toContain(
      'checkout.paymentReturn.receivedBodyNoNumber',
    );
    vi.advanceTimersByTime(125000);
    TestBed.tick();
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.receivedTitle');
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.stillPending');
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

  it.each([
    ['3', 'refunded', 'refundBody'],
    ['3', 'partial_refund', 'partialRefundBody'],
    ['6', 'refunded', 'refundBody'],
    ['7', 'partial_refund', 'partialRefundBody'],
  ])(
    'prioritizes the confirmed payment outcome over invoice_status %s for %s',
    (invoice_status, payment_status, body) => {
      const { fixture, calls } = setup([of(paymentStatus({ invoice_status, payment_status }))]);
      TestBed.tick();
      const text = fixture.nativeElement.textContent;
      expect(text).toContain('checkout.paymentReturn.refundTitle');
      expect(text).toContain('checkout.paymentReturn.' + body);
      expect(text).not.toContain('checkout.paymentReturn.paidTitle');
      expect(text).not.toContain('checkout.paymentReturn.closedTitle');
      vi.advanceTimersByTime(10000);
      expect(calls).toEqual([7]);
    },
  );

  it.each(['6', '7'])('does not infer a refund from invoice_status %s alone', (invoice_status) => {
    const { fixture } = setup([of(paymentStatus({ invoice_status, payment_status: 'paid' }))]);
    TestBed.tick();
    expect(fixture.nativeElement.textContent).toContain('checkout.paymentReturn.closedTitle');
    expect(fixture.nativeElement.textContent).not.toContain('checkout.paymentReturn.refundTitle');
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

  it.each([true, false])(
    'takes keyboard retry to the paid heading before the invoice link (signed in = %s)',
    (authenticated) => {
      const { fixture, resumes } = setup(
        [
          of(paymentStatus({ payment_status: 'failed', can_retry: true })),
          of(paymentStatus({})),
          of(paymentStatus({ invoice_status: '3', payment_status: 'paid' })),
        ],
        authenticated,
      );
      TestBed.tick();
      const root: HTMLElement = fixture.nativeElement;
      const retry = root.querySelector('button')!;
      retry.focus();
      retry.click();
      TestBed.tick();
      vi.advanceTimersByTime(2000);
      TestBed.tick();

      expect(resumes).toHaveLength(1);
      expect(document.activeElement).toBe(root.querySelector('h1'));
      expect(root.querySelector('[role="status"]')?.textContent).toContain(
        'checkout.paymentReturn.paidBody',
      );
      expect(root.querySelector('a')?.getAttribute('href')).toBe(
        authenticated ? '/account/invoices/7' : '/checkout/confirm/7',
      );
    },
  );

  it('leaves focus alone on an initial paid response', () => {
    const { fixture } = setup([of(paymentStatus({ invoice_status: '3', payment_status: 'paid' }))]);
    const previous = document.activeElement;
    TestBed.tick();
    expect(fixture.nativeElement.querySelector('h1')).toBeTruthy();
    expect(document.activeElement).toBe(previous);
  });

  it('does not carry retry focus to a different invoice on the same route', () => {
    const { fixture, selectInvoice } = setup(
      [
        of(paymentStatus({ payment_status: 'failed', can_retry: true })),
        of(paymentStatus({})),
        of(paymentStatus({ invoice_id: 8, invoice_status: '3', payment_status: 'paid' })),
      ],
      false,
    );
    TestBed.tick();
    const retry: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    retry.focus();
    retry.click();
    TestBed.tick();
    const previous = document.activeElement;
    selectInvoice('8');
    TestBed.tick();
    expect(fixture.nativeElement.querySelector('h1')).toBeTruthy();
    expect(document.activeElement).toBe(previous);
  });

  it('leaves a pointer retry out of the keyboard focus flow', () => {
    const { fixture } = setup(
      [
        of(paymentStatus({ payment_status: 'failed', can_retry: true })),
        of(paymentStatus({ invoice_status: '3', payment_status: 'paid' })),
      ],
      false,
    );
    TestBed.tick();
    const retry: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    retry.focus();
    retry.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    TestBed.tick();
    expect(fixture.nativeElement.querySelector('h1')).toBeTruthy();
    expect(document.activeElement).not.toBe(fixture.nativeElement.querySelector('h1'));
  });

  it('does not move focus back if the customer navigates away during retry', () => {
    const { fixture } = setup(
      [
        of(paymentStatus({ payment_status: 'failed', can_retry: true })),
        of(paymentStatus({})),
        of(paymentStatus({ invoice_status: '3', payment_status: 'paid' })),
      ],
      false,
    );
    TestBed.tick();
    const retry: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    retry.focus();
    retry.click();
    TestBed.tick();
    const outside = document.body.appendChild(document.createElement('button'));
    try {
      outside.focus();
      vi.advanceTimersByTime(2000);
      TestBed.tick();
      expect(document.activeElement).toBe(outside);
      expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain(
        'checkout.paymentReturn.paidBody',
      );
    } finally {
      outside.remove();
    }
  });

  it.each([true, false])(
    'resumes status checks after a single explicit retry (signed in = %s)',
    (authenticated) => {
      const { fixture, calls, resumes } = setup(
        [
          of(paymentStatus({ payment_status: 'failed', can_retry: true })),
          of(paymentStatus({ payment_status: 'pending' })),
          of(paymentStatus({ invoice_status: '3', payment_status: 'paid' })),
        ],
        authenticated,
      );
      TestBed.tick();
      vi.advanceTimersByTime(30000);
      expect(calls).toEqual([7]);
      const root: HTMLElement = fixture.nativeElement;
      root.querySelector('button')!.click();
      TestBed.tick();
      expect(resumes).toEqual([{ id: 7, provider: undefined }]);
      expect(root.textContent).toContain('checkout.paymentReturn.confirmingBody');
      expect(root.textContent).not.toContain('checkout.paymentReturn.stillPending');

      vi.advanceTimersByTime(2000);
      TestBed.tick();
      expect(root.textContent).toContain('checkout.paymentReturn.paidTitle');
      vi.advanceTimersByTime(30000);
      expect(calls).toEqual([7, 7, 7]);
      expect(resumes).toHaveLength(1);
    },
  );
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
