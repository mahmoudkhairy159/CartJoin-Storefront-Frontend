import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';

import { CheckoutApi } from '@core/api/checkout.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { TenantService } from '@core/tenant/tenant.service';
import { InvoicePaymentAction } from '@domain/models/commerce.model';
import { InvoicePaymentActionComponent } from './invoice-payment-action.component';

describe('Invoice payment reconciliation', () => {
  afterEach(() => vi.useRealTimers());

  it('auto-polls while verification is pending and blocks another payment', () => {
    vi.useFakeTimers();
    const reads: number[] = [];
    const attempts: number[] = [];
    const pending: InvoicePaymentAction = {
      state: 'reconciling',
      provider: 'paymob',
      redirect_url: null,
      proof_required: false,
      proof_expires_at: null,
      test_actions_available: true,
      payment_id: 12,
    };
    TestBed.configureTestingModule({
      imports: [InvoicePaymentActionComponent],
      providers: [
        provideTranslateService(),
        { provide: CheckoutApi, useValue: {} },
        {
          provide: SessionStore,
          useValue: { generation: signal(1), isAuthenticated: signal(true) },
        },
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
