import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, of } from 'rxjs';

import englishCatalog from '../../../../../../public/i18n/en.json';
import arabicCatalog from '../../../../../../public/i18n/ar.json';
import { EngagementApi } from '@core/api/engagement.api';
import { GuestShoppingAccess } from '@core/api/guest-shopping-access.service';
import { MoneyApi } from '@core/api/money.api';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { TenantService } from '@core/tenant/tenant.service';
import { InvoiceStatus, invoiceDocumentTitle } from '@domain/enums/order-status.enum';
import { Invoice } from '@domain/models/commerce.model';
import { InvoiceDetailComponent } from './invoice-detail.component';

describe('InvoiceDetailComponent purchase links', () => {
  it.each(['en', 'ar'] as const)('translates invoice dates, cancellation and amounts in %s', (lang) => {
    TestBed.configureTestingModule({ providers: [provideTranslateService()] });
    const translations = TestBed.inject(TranslateService);
    translations.setTranslation(lang, lang === 'en' ? englishCatalog : arabicCatalog);
    translations.use(lang);

    expect(translations.instant('account.issuedOn')).toBe(lang === 'en' ? 'Issued on' : 'صدرت في');
    expect(translations.instant('account.cancelledOn')).toBe(lang === 'en' ? 'cancelled' : 'أُلغيت');
    const reason = lang === 'en' ? 'Duplicate' : 'مكررة';
    expect(translations.instant('account.cancelReason', { reason })).toBe(
      lang === 'en' ? 'Cancellation reason: Duplicate' : 'سبب الإلغاء: مكررة',
    );
    expect(translations.instant('account.amountPaid', { amount: '60.00' })).toBe(
      lang === 'en' ? 'Paid so far: 60.00' : 'المدفوع حتى الآن: 60.00',
    );
    expect(translations.instant('account.amountDue', { amount: '40.00' })).toBe(
      lang === 'en' ? 'Remaining: 40.00' : 'المتبقي: 40.00',
    );
    const catalog = lang === 'en' ? englishCatalog : arabicCatalog;
    for (const label of ['invoice', 'issuedOn', 'amountDue', 'refundPostsWallet', 'refundPostsOriginal']) {
      expect(catalog.errors).not.toHaveProperty(label);
    }
    expect(translations.instant('errors.required')).toBe(catalog.errors.required);
    expect(translations.instant('errors.minLength', { count: 6 })).toContain('6');
  });

  it('distinguishes issued, partly paid, paid and cancelled document titles', () => {
    expect(invoiceDocumentTitle(InvoiceStatus.Issued)).toBe('account.invoice');
    expect(invoiceDocumentTitle(InvoiceStatus.Issued, InvoiceStatus.Issued)).toBe('account.invoiceDocument.unpaid');
    expect(invoiceDocumentTitle(InvoiceStatus.Issued, InvoiceStatus.Paid)).toBe('account.invoiceDocument.paid');
    expect(invoiceDocumentTitle(InvoiceStatus.PartiallyPaid)).toBe('account.invoiceDocument.partiallyPaid');
    expect(invoiceDocumentTitle(InvoiceStatus.Paid)).toBe('account.invoiceDocument.paid');
    expect(invoiceDocumentTitle(InvoiceStatus.Cancelled)).toBe('account.invoiceDocument.cancelled');
  });

  it('requests credit notes for the exact invoice and cancels the prior read on navigation', () => {
    const routeParams = new BehaviorSubject(convertToParamMap({ id: '45' }));
    TestBed.configureTestingModule({
      imports: [InvoiceDetailComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: GuestShoppingAccess, useValue: { resolve: (path: string) => of({ path }) } },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: routeParams, snapshot: { paramMap: routeParams.value } },
        },
        {
          provide: SessionStore,
          useValue: { isAuthenticated: signal(true), generation: signal(0) },
        },
        { provide: TenantService, useValue: { tenantId: signal('store') } },
        { provide: ToastService, useValue: {} },
        { provide: MoneyApi, useValue: {} },
        { provide: EngagementApi, useValue: {} },
      ],
    }).overrideComponent(InvoiceDetailComponent, { set: { template: '', imports: [] } });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(InvoiceDetailComponent);
    fixture.detectChanges();
    http.expectOne((request) => request.url.endsWith('/invoices/45')).flush({ data: purchase(45) });
    fixture.detectChanges();
    expect(fixture.componentInstance.invoice()?.id).toBe(45);
    const priorNotes = http.expectOne((request) => request.url.endsWith('/credit-notes'));
    expect(priorNotes.request.params.keys()).toEqual(['invoiceId']);
    expect(priorNotes.request.params.get('invoiceId')).toBe('45');

    routeParams.next(convertToParamMap({ id: '46' }));
    expect(fixture.componentInstance.invoice()).toBeNull();
    fixture.detectChanges();
    expect(priorNotes.cancelled).toBe(true);
    http.expectOne((request) => request.url.endsWith('/invoices/46')).flush({ data: purchase(46) });
    fixture.detectChanges();
    const currentNotes = http.expectOne((request) => request.url.endsWith('/credit-notes'));
    expect(currentNotes.request.params.keys()).toEqual(['invoiceId']);
    expect(currentNotes.request.params.get('invoiceId')).toBe('46');
    currentNotes.flush({
      data: {
        data: [
          {
            id: 3,
            credit_note_number: 'CN-3',
            grand_total: '5.00',
            created_at: '2026-01-01',
            invoice_id: 46,
          },
        ],
        pagination: { total: 1, per_page: 15, current_page: 1, last_page: 1 },
      },
    });

    expect(fixture.componentInstance.invoice()?.id).toBe(46);
    expect(fixture.componentInstance.creditNotes().map((note) => note.id)).toEqual([3]);
    http.verify();
  });
});

function purchase(id: number): Invoice {
  return {
    id,
    invoice_number: `INV-${id}`,
    status: InvoiceStatus.Issued,
    status_label: 'Issued',
    subtotal: '10.00',
    discount_total: '0.00',
    tax_total: '0.00',
    shipping_total: '0.00',
    grand_total: '10.00',
    created_at: '2026-01-01',
  };
}
