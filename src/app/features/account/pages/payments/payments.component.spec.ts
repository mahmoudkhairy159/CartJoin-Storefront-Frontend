import { registerLocaleData } from '@angular/common';
import localeAr from '@angular/common/locales/ar';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Params, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';

import { QueryParams } from '@core/api/api-client.service';
import { EngagementApi } from '@core/api/engagement.api';
import { MoneyApi } from '@core/api/money.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { I18nService } from '@core/i18n/i18n.service';
import { Paginated } from '@core/models/paginated.model';
import { ToastService } from '@core/notifications/toast.service';
import { TenantService } from '@core/tenant/tenant.service';
import {
  RefundDestination,
  RefundFundingRail,
  RefundStatus,
} from '@domain/enums/order-status.enum';
import { CreditNote, InvoicePaymentAction, Payment, Refund } from '@domain/models/commerce.model';
import { DrawerService } from '@shared/components';
import { PaymentsComponent } from './payments.component';

const created_at = '2026-01-01T12:00:00Z';

describe('PaymentsComponent purchase history', () => {
  beforeAll(() => registerLocaleData(localeAr));

  it('shows translated payment states when a receipt lacks the server label', () => {
    const payments = () => of(page([
      payment(1, { status: 'paid' }),
      payment(2, { status: 5 }),
      payment(3, { status: 'partial_refund' }),
    ]));
    const { root } = render({ payments });
    expect(root.textContent).toContain('checkout.paymentStatus.paid');
    expect(root.textContent).toContain('checkout.paymentStatus.failed');
    expect(root.textContent).toContain('checkout.paymentStatus.partial_refund');
  });

  it('refreshes the visible payment page and opened receipt on a language change only', () => {
    const unrelated = signal(0);
    const payments = vi.fn(({ page: number = 1 }: QueryParams = {}) => {
      unrelated();
      return of(
        page(
          [payment(Number(number), { provider_label: 'Paymob', status_label: 'Paid' })],
          Number(number),
          2,
        ),
      );
    });
    const refunds = vi.fn(() => of(page([refund(55)])));
    const creditNotes = vi.fn(() => of(page([note(7)])));
    const detail = vi.fn(() => of(refund(55, { status_label: 'Succeeded' })));
    const { fixture, root, language } = render({ payments, refunds, creditNotes, refund: detail });
    fixture.componentInstance.paymentHistory.goTo(2);
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('article.ticket button')!.click();
    fixture.detectChanges();
    expect(root.textContent).toContain('Succeeded');
    expect(root.textContent).toContain('1 Jan 2026');

    unrelated.set(1);
    fixture.detectChanges();
    expect(payments).toHaveBeenCalledTimes(2);
    expect(detail).toHaveBeenCalledTimes(1);

    payments.mockReturnValueOnce(
      of(page([payment(2, { provider_label: 'باي موب', status_label: 'مدفوع' })], 2, 2)),
    );
    detail.mockReturnValueOnce(of(refund(55, { status_label: 'تم استرداد المبلغ' })));
    language.set('ar');
    fixture.detectChanges();
    expect(payments.mock.calls.map(([params]) => params?.['page'])).toEqual([1, 2, 2]);
    expect(detail).toHaveBeenNthCalledWith(2, 55);
    expect(refunds).toHaveBeenCalledTimes(1);
    expect(creditNotes).toHaveBeenCalledTimes(1);
    expect(root.textContent).toContain('باي موب');
    expect(root.textContent).toContain('مدفوع');
    expect(root.textContent).toContain('تم استرداد المبلغ');
    expect(root.textContent).toContain('يناير');
    expect(root.textContent).not.toMatch(/Jan|Succeeded|Paymob|Paid/);
  });

  it('discards late locale responses and forgets receipt selection on account changes', () => {
    const priorPage = new Subject<Paginated<Payment>>();
    const priorReceipt = new Subject<Refund>();
    const payments = vi
      .fn()
      .mockReturnValueOnce(priorPage)
      .mockReturnValue(of(page([payment(21)])));
    const detail = vi
      .fn()
      .mockReturnValueOnce(priorReceipt)
      .mockReturnValue(of(refund(55, { status_label: 'جديد' })));
    const { fixture, language, generation } = render({
      payments,
      refund: detail,
      refunds: () => of(page([refund(55)])),
    });
    const component = fixture.componentInstance;
    component.showReceipt(55);
    fixture.detectChanges();
    language.set('ar');
    priorPage.next(page([payment(100)]));
    priorReceipt.next(refund(55, { status_label: 'Stale' }));
    expect(component.paymentHistory.state().status).toBe('loading');
    expect(component.receipt()).toBeNull();
    fixture.detectChanges();
    priorReceipt.error(new Error('old request'));
    expect(component.paymentHistory.state().page?.items[0]?.id).toBe(21);
    expect(component.receipt()?.status_label).toBe('جديد');
    expect(component.receiptError()).toBe(false);

    generation.set(2);
    fixture.detectChanges();
    expect(component.receipt()).toBeNull();
    expect(detail).toHaveBeenCalledTimes(2);
  });

  it('only reloads a chosen receipt and allows a failed read to be retried', () => {
    const detail = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of(refund(55, { status_label: 'تم استرداد المبلغ' })));
    const { fixture, language, root } = render({
      refunds: () => of(page([refund(55)])),
      refund: detail,
    });
    language.set('ar');
    fixture.detectChanges();
    expect(detail).not.toHaveBeenCalled();
    const open = root.querySelector<HTMLButtonElement>('article.ticket button')!;
    open.click();
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    open.click();
    fixture.detectChanges();
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(root.textContent).toContain('تم استرداد المبلغ');
    expect(detail).toHaveBeenCalledTimes(2);
  });

  it('does not resubmit a proof or retry payment when the language changes mid-request', () => {
    const transfer = payment(1, { provider: 'bank_transfer', status: 'awaiting_confirmation' });
    const failed = payment(2, { status: 'failed', retry_available: true, retry_order_id: 44 });
    const upload = new Subject<Payment>();
    const uploadProof = vi.fn(() => upload);
    const payOrder = vi.fn(() => new Subject<never>());
    const payments = vi
      .fn()
      .mockReturnValueOnce(of(page([transfer, failed])))
      .mockReturnValue(of(page([{ ...transfer, status_label: 'قيد المراجعة' }, failed])));
    const { fixture, language } = render({ payments, uploadProof, payOrder });
    const component = fixture.componentInstance;
    component.openProof(transfer);
    const file = new File(['proof'], 'proof.pdf');
    component.proofFile.set(file);
    component.submitProof();
    component.retry(failed);
    language.set('ar');
    fixture.detectChanges();
    expect(component.proofFile()).toBe(file);
    expect(component.uploading()).toBe(true);
    expect(component.retrying()).toBe(2);
    upload.next({ ...transfer, status_label: 'Old language' });
    fixture.detectChanges();
    expect(component.paymentHistory.state().page?.items[0]?.status_label).toBe('قيد المراجعة');
    expect(uploadProof).toHaveBeenCalledTimes(1);
    expect(payOrder).toHaveBeenCalledTimes(1);
  });

  it('pages payments, refunds and credit notes independently and can retry one failing section', () => {
    const payments = vi.fn(({ page: number = 1 }: QueryParams = {}) =>
      of(page([payment(30 + Number(number))], Number(number), 2)),
    );
    const refunds = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new Error('no response')))
      .mockImplementation(({ page: number = 1 }: QueryParams = {}) =>
        of(page([refund(50 + Number(number))], Number(number), 2)),
      );
    const creditNotes = vi.fn(({ page: number = 1 }: QueryParams = {}) =>
      of(page([note(60 + Number(number))], Number(number), 2)),
    );
    const { fixture, root } = render({ payments, refunds, creditNotes });
    const refundSection = root.querySelector('[aria-labelledby="refund-history-title"]')!;
    const noteSection = root.querySelector('[aria-labelledby="credit-note-history-title"]')!;
    const paymentSection = root.querySelector('[aria-label="account.payments"]')!;

    expect(refundSection.querySelector('[role="alert"]')?.textContent).toContain(
      'account.refundHistory.loadFailed',
    );
    expect(refundSection.textContent).not.toContain('account.refundHistory.empty');
    expect(paymentSection.textContent).toContain('PAY-31');
    expect(noteSection.textContent).toContain('CN-61');

    refundSection.querySelector('button')!.click();
    fixture.detectChanges();
    expect(refundSection.querySelector('[role="alert"]')).toBeNull();
    expect(refunds.mock.calls.map(([params]) => params.page)).toEqual([1, 1]);

    (refundSection.querySelector('nav button:last-child') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(refunds.mock.lastCall?.[0].page).toBe(2);
    expect(payments).toHaveBeenCalledTimes(1);
    expect(creditNotes).toHaveBeenCalledTimes(1);

    (noteSection.querySelector('nav button:last-child') as HTMLButtonElement).click();
    (paymentSection.querySelector('nav button:last-child') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(creditNotes.mock.lastCall?.[0]?.['page']).toBe(2);
    expect(payments.mock.lastCall?.[0]?.['page']).toBe(2);
  });

  it('shows a cancellation refund while its credit note is still absent, and opens an exact issued note', () => {
    const creditNote = vi.fn(() => of(note(987)));
    const { fixture, root, query } = render({
      refunds: () =>
        of(
          page([
            refund(1, {
              status: RefundStatus.Pending,
              source_type: 'order_cancellation',
              credit_note_id: null,
            }),
            refund(2, {
              status: RefundStatus.Succeeded,
              funding_rail: RefundFundingRail.GiftCard,
              credit_note_id: 987,
              credit_note_number: 'CN-987',
            }),
            refund(3, { status: RefundStatus.Failed, replacement_refund_id: 2 }),
          ]),
        ),
      creditNote,
    });
    const refunds = root.querySelectorAll<HTMLElement>(
      '[aria-labelledby="refund-history-title"] article',
    );

    expect(refunds).toHaveLength(3);
    expect(refunds.item(0).textContent).toContain('account.refundHistory.source.cancellation');
    expect(refunds.item(0).textContent).toContain('account.refundHistory.status.pending');
    expect(refunds.item(0).querySelector('a')?.getAttribute('href')).toBe('/account/invoices/45');
    expect(refunds.item(0).querySelector('[href*="creditNoteId"]')).toBeNull();
    expect(refunds.item(1).textContent).toContain('account.refundHistory.settled.giftCard');
    expect(refunds.item(1).querySelector('[href*="creditNoteId=987"]')?.textContent).toContain(
      'CN-987',
    );
    expect(refunds.item(2).textContent).toContain('account.refundHistory.status.replaced');

    query.next(convertToParamMap({ creditNoteId: 987 }));
    fixture.detectChanges();
    expect(creditNote).toHaveBeenCalledWith(987);
    expect(
      root.querySelector('[aria-labelledby="credit-note-detail-title"]')?.textContent,
    ).toContain('CN-987');
  });

  it('can upload proof for a transfer older than the first 25 history records', () => {
    const olderPayment = payment(8, { status: 'awaiting_confirmation', provider: 'bank_transfer' });
    const paymentDetail = vi.fn(() => of(olderPayment));
    const invoicePaymentAction = vi.fn(() => of(proofAction(8)));
    const uploadProof = vi.fn(() =>
      of({ ...olderPayment, status: 'pending_approval', has_proof: true }),
    );
    const payments = vi.fn(() =>
      of(
        page(
          Array.from({ length: 25 }, (_, index) => payment(9 + index)),
          1,
          2,
        ),
      ),
    );
    const { fixture, root } = render(
      { payments, payment: paymentDetail, invoicePaymentAction, uploadProof },
      { paymentId: 8, invoiceId: 45 },
    );
    const proofCard = root.querySelector('[aria-labelledby="transfer-proof-title"]')!;

    expect(payments).toHaveBeenCalledWith({ page: 1, per_page: 25 });
    expect(paymentDetail).toHaveBeenCalledWith(8);
    expect(invoicePaymentAction).toHaveBeenCalledWith(45);
    expect(proofCard.textContent).toContain('INV-45');
    proofCard.querySelector('button')!.click();

    const file = new File(['test receipt'], 'receipt.pdf', { type: 'application/pdf' });
    fixture.componentInstance.proofFile.set(file);
    fixture.componentInstance.submitProof();
    expect(uploadProof).toHaveBeenCalledWith(8, file, undefined);
  });

  it.each([
    {
      proof: payment(8, {
        status: 'awaiting_confirmation',
        provider: 'bank_transfer',
        invoice_id: 46,
      }),
      action: proofAction(8),
    },
    {
      proof: payment(8, { status: 'awaiting_confirmation', provider: 'bank_transfer' }),
      action: proofAction(9),
    },
    {
      proof: payment(8, {
        status: 'awaiting_confirmation',
        provider: 'bank_transfer',
        proof_expires_at: created_at,
      }),
      action: proofAction(8),
    },
  ])(
    'withholds proof upload when an invoice, payment or eligibility no longer matches',
    ({ proof, action }) => {
      const { root } = render(
        { payment: () => of(proof), invoicePaymentAction: () => of(action) },
        { paymentId: 8, invoiceId: 45 },
      );
      const card = root.querySelector('[aria-labelledby="transfer-proof-title"]')!;

      expect(card.textContent).toContain('account.transferProofUnavailable');
      expect(card.querySelector('button')).toBeNull();
    },
  );

  it('clears a prior buyer or storefront history and ignores late detail and list responses', () => {
    const prior = new Subject<Paginated<Payment>>();
    const priorNote = new Subject<CreditNote>();
    const payments = vi
      .fn()
      .mockReturnValueOnce(prior)
      .mockReturnValueOnce(of(page([payment(90)])))
      .mockReturnValueOnce(of(page([payment(100)])));
    const creditNote = vi.fn().mockReturnValueOnce(priorNote).mockReturnValue(of(undefined));
    const { fixture, root, tenant, generation } = render(
      { payments, creditNote },
      { creditNoteId: 12 },
    );

    prior.next(page([payment(80)]));
    fixture.detectChanges();
    expect(root.textContent).toContain('PAY-80');

    generation.set(2);
    expect(fixture.componentInstance.paymentHistory.state().status).toBe('loading');
    prior.next(page([payment(81)]));
    priorNote.next(note(12));
    fixture.detectChanges();
    expect(root.textContent).not.toContain('PAY-80');
    expect(root.textContent).not.toContain('PAY-81');
    expect(root.textContent).not.toContain('CN-12');
    expect(root.textContent).toContain('PAY-90');

    tenant.set('second-store');
    expect(fixture.componentInstance.paymentHistory.state().status).toBe('loading');
    fixture.detectChanges();
    expect(root.textContent).not.toContain('PAY-90');
    expect(root.textContent).toContain('PAY-100');
  });
});

function render(api: Partial<OrdersApi>, params: Params = {}) {
  const query = new BehaviorSubject(convertToParamMap(params));
  const generation = signal(1);
  const language = signal<'en' | 'ar'>('en');
  const tenant = signal('first-store');

  TestBed.configureTestingModule({
    imports: [PaymentsComponent],
    providers: [
      provideRouter([]),
      provideTranslateService(),
      {
        provide: ActivatedRoute,
        useValue: { queryParamMap: query, snapshot: { queryParamMap: query.value } },
      },
      { provide: SessionStore, useValue: { isAuthenticated: signal(true), generation } },
      { provide: TenantService, useValue: { tenantId: tenant } },
      { provide: I18nService, useValue: { language } },
      { provide: ToastService, useValue: { show: vi.fn() } },
      { provide: MoneyApi, useValue: {} },
      { provide: EngagementApi, useValue: {} },
      {
        provide: OrdersApi,
        useValue: {
          payments: () => of(page([])),
          refunds: () => of(page([])),
          creditNotes: () => of(page([])),
          ...api,
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(PaymentsComponent);
  fixture.detectChanges();

  return {
    fixture,
    root: fixture.nativeElement as HTMLElement,
    query,
    language,
    generation,
    tenant,
    drawer: TestBed.inject(DrawerService),
  };
}

function page<T>(items: T[], current_page = 1, last_page = 1): Paginated<T> {
  return {
    items,
    pagination: {
      current_page,
      last_page,
      total: items.length,
      per_page: 25,
      from: null,
      to: null,
    },
  };
}

function payment(id: number, overrides: Partial<Payment> = {}): Payment {
  return {
    id,
    created_at,
    amount: '12.50',
    provider: 'paymob',
    status: 'paid',
    invoice_id: 45,
    invoice_number: 'INV-45',
    ...overrides,
  };
}

function refund(id: number, overrides: Partial<Refund> = {}): Refund {
  return {
    id,
    created_at,
    amount: '10.00',
    currency: 'EGP',
    status: RefundStatus.Pending,
    destination: RefundDestination.OriginalPayment,
    invoice_id: 45,
    invoice_number: 'INV-45',
    ...overrides,
  };
}

function note(id: number): CreditNote {
  return {
    id,
    created_at,
    credit_note_number: `CN-${id}`,
    grand_total: '10.00',
    invoice_id: 45,
    invoice_number: 'INV-45',
  };
}

function proofAction(payment_id: number): InvoicePaymentAction {
  return {
    state: 'awaiting_confirmation',
    payment_id,
    proof_required: true,
    provider: 'bank_transfer',
    redirect_url: null,
  };
}
