import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Observable, Subject, of, throwError } from 'rxjs';

import { CheckoutApi } from '@core/api/checkout.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { TenantService } from '@core/tenant/tenant.service';
import { InvoicePaymentAction } from '@domain/models/commerce.model';
import { InvoicePaymentActionComponent } from './invoice-payment-action.component';

const PENDING: InvoicePaymentAction = {
  state: 'reconciling',
  provider: 'paymob',
  redirect_url: null,
  proof_required: false,
  proof_expires_at: null,
  test_actions_available: false,
  payment_id: 12,
};

describe('Invoice payment reconciliation', () => {
  afterEach(() => vi.useRealTimers());

  function configure(options: {
    reads: number[];
    actions: Observable<InvoicePaymentAction | undefined>[];
    tenantId?: ReturnType<typeof signal<string>>;
  }): { fixture: ComponentFixture<InvoicePaymentActionComponent> } {
    let index = 0;
    TestBed.configureTestingModule({
      imports: [InvoicePaymentActionComponent],
      providers: [
        provideTranslateService(),
        { provide: CheckoutApi, useValue: {} },
        {
          provide: SessionStore,
          useValue: { generation: signal(1), isAuthenticated: signal(true) },
        },
        { provide: TenantService, useValue: { tenantId: options.tenantId ?? signal('tenant') } },
        {
          provide: OrdersApi,
          useValue: {
            invoicePaymentAction: () => {
              options.reads.push(45);
              return options.actions[index++] ?? of(PENDING);
            },
            resumeInvoicePayment: () => of(PENDING),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(InvoicePaymentActionComponent);
    fixture.componentRef.setInput('invoiceId', 45);
    return { fixture };
  }

  it('auto-polls while verification is pending and blocks another payment', () => {
    vi.useFakeTimers();
    const reads: number[] = [];
    const attempts: number[] = [];
    const pending: InvoicePaymentAction = { ...PENDING, test_actions_available: true };
    TestBed.configureTestingModule({
      imports: [InvoicePaymentActionComponent],
      providers: [
        provideTranslateService(),
        { provide: CheckoutApi, useValue: {} },
        {
          provide: SessionStore,
          useValue: { generation: signal(1), isAuthenticated: signal(true) },
        },
        { provide: TenantService, useValue: { tenantId: signal('tenant') } },
        {
          provide: OrdersApi,
          useValue: {
            invoicePaymentAction: (id: number) => {
              reads.push(id);
              return of(reads.length >= 3 ? { ...pending, state: 'paid' } : pending);
            },
            resumeInvoicePayment: (id: number) => {
              attempts.push(id);
              return of(pending);
            },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(InvoicePaymentActionComponent);
    fixture.componentRef.setInput('invoiceId', 45);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain(
      'account.paymentReconciling',
    );
    expect(fixture.nativeElement.querySelector('app-test-payment')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('account.resumePayment');

    // The shared backoff refreshes on its own: 2s.
    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(reads).toEqual([45, 45]);

    // A manual refresh still works alongside the automatic one.
    fixture.nativeElement.querySelector('button')?.click();
    fixture.detectChanges();
    expect(reads).toEqual([45, 45, 45]);
    expect(attempts).toEqual([]);

    // The third read returned `paid`: the schedule stops and the box clears.
    vi.advanceTimersByTime(10000);
    fixture.detectChanges();
    expect(reads).toEqual([45, 45, 45]);
    expect(fixture.nativeElement.querySelector('button')).toBeNull();

    fixture.destroy();
  });

  it('reschedules polling after a failed poll while the payment is still pending', () => {
    vi.useFakeTimers();
    const reads: number[] = [];
    const { fixture } = configure({
      reads,
      actions: [
        of(PENDING),
        throwError(() => new Error('network')),
        of(PENDING),
        of({ ...PENDING, state: 'paid' }),
      ],
    });
    fixture.detectChanges();
    expect(reads).toEqual([45]);
    expect(fixture.componentInstance.failed()).toBe(false);

    // Second read errors: the box reports the failure…
    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(reads).toEqual([45, 45]);
    expect(fixture.componentInstance.failed()).toBe(true);

    // …but the schedule resumed: the next tick still fires.
    vi.advanceTimersByTime(3000);
    fixture.detectChanges();
    expect(reads).toEqual([45, 45, 45]);

    // And a terminal state ends it.
    vi.advanceTimersByTime(5000);
    fixture.detectChanges();
    expect(reads).toEqual([45, 45, 45, 45]);
    const stoppedAt = reads.length;
    vi.advanceTimersByTime(30000);
    expect(reads).toHaveLength(stoppedAt);

    fixture.destroy();
  });

  it('checks a pending payment after resume without cancelling a slow status read', () => {
    vi.useFakeTimers();
    const reads: number[] = [];
    const pending = new Subject<InvoicePaymentAction>();
    const { fixture } = configure({
      reads,
      actions: [of({ ...PENDING, state: 'ready' }), pending],
    });
    TestBed.tick();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector('button')!.click();
    TestBed.tick();
    expect(root.textContent).toContain('account.paymentReconciling');

    vi.advanceTimersByTime(2000);
    TestBed.tick();
    expect(reads).toEqual([45, 45]);
    vi.advanceTimersByTime(3000);
    TestBed.tick();
    expect(reads).toEqual([45, 45]);

    pending.next({ ...PENDING, reason_code: 'payment-review' });
    pending.complete();
    TestBed.tick();
    expect(root.textContent).toContain('checkoutRecovery.review');
    vi.advanceTimersByTime(30000);
    TestBed.tick();
    expect(reads).toEqual([45, 45]);
  });

  it('caps automatic polling at the two-minute window', () => {
    vi.useFakeTimers();
    const reads: number[] = [];
    const { fixture } = configure({ reads, actions: [] });
    fixture.detectChanges();

    // Initial read + 13 ticks (2s, 3s, 5s, then every 10s to 110s); change
    // detection runs between polls, exactly as in the browser.
    let elapsed = 0;
    while (elapsed < 130000) {
      elapsed += 5000;
      vi.advanceTimersByTime(5000);
      fixture.detectChanges();
    }
    expect(reads).toHaveLength(14);

    // The window is spent: no more automatic reads (manual refresh still works).
    vi.advanceTimersByTime(60000);
    fixture.detectChanges();
    expect(reads).toHaveLength(14);

    fixture.destroy();
  });

  it('resets the polling schedule when the storefront scope changes', () => {
    vi.useFakeTimers();
    const tenantId = signal('first-store');
    const reads: number[] = [];
    const { fixture } = configure({
      reads,
      actions: [of(PENDING), of(undefined), of(undefined)],
      tenantId,
    });
    fixture.detectChanges();
    expect(reads).toEqual([45]);

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(reads).toEqual([45, 45]);

    // Changing tenant reads the invoice in the new scope once and cancels the old schedule.
    tenantId.set('second-store');
    fixture.detectChanges();
    expect(fixture.componentInstance.action()).toBeNull();
    expect(reads).toEqual([45, 45, 45]);

    vi.advanceTimersByTime(30000);
    fixture.detectChanges();
    expect(reads).toEqual([45, 45, 45]);

    fixture.destroy();
  });

  it('links the invoice to its exact bank transfer and clears the link across storefronts', () => {
    const tenantId = signal('first-store');
    const awaitingProof: InvoicePaymentAction = {
      state: 'awaiting_confirmation',
      provider: 'bank_transfer',
      redirect_url: null,
      proof_required: true,
      payment_id: 8,
    };
    TestBed.configureTestingModule({
      imports: [InvoicePaymentActionComponent],
      providers: [
        provideRouter([]),
        provideTranslateService(),
        { provide: CheckoutApi, useValue: {} },
        {
          provide: SessionStore,
          useValue: { generation: signal(1), isAuthenticated: signal(true) },
        },
        { provide: TenantService, useValue: { tenantId } },
        {
          provide: OrdersApi,
          useValue: {
            invoicePaymentAction: () =>
              of(tenantId() === 'first-store' ? awaitingProof : undefined),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(InvoicePaymentActionComponent);
    fixture.componentRef.setInput('invoiceId', 45);
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/account/payments?invoiceId=45&paymentId=8');

    tenantId.set('second-store');
    expect(fixture.componentInstance.action()).toBeNull();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('a')).toBeNull();

    fixture.destroy();
  });
});
