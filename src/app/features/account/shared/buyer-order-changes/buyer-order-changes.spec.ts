import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Observable, Subject, of, throwError } from 'rxjs';

import { BuyerOrderChangeOrderPage, BuyerOrderChangeRequest, OrdersApi } from '@core/api/orders.api';
import { OrderStatus } from '@domain/enums/order-status.enum';
import { AccountStore } from '../../account.store';
import { BuyerOrderChangeHistoryComponent } from './buyer-order-change-history.component';
import { BuyerOrderChangeRequestsComponent } from './buyer-order-change-requests.component';

const saved: BuyerOrderChangeRequest = {
  id: 13, invoice_id: 22, order_id: 5, order_number: 'STORE-5', order_item_id: 8,
  quantity: 1, reason: 'An extra unit', decision: 'approved', revision: 2,
  review_reason: null, created_at: '2026-11-19T00:00:00Z', reviewed_at: null,
  amendment: { id: 11, status: 'pending', refund_status: 'partial', refund_counts: { total: 2, settled: 1, failed: 0 } },
};
const page = {
  items: [saved],
  pagination: { current_page: 1, last_page: 1, total: 1, per_page: 15 },
  eligible_items: [{ order_item_id: 8, max_quantity: 2 }],
};

function configure(api: Partial<OrdersApi>) {
  const scope = signal<string | null>('buyer-a-in-store-one');
  TestBed.configureTestingModule({ providers: [
    provideTranslateService(), provideRouter([]), { provide: OrdersApi, useValue: api },
    { provide: AccountStore, useValue: { scope, request: <T>(source: Observable<T>) => source } },
  ] });
  return scope;
}

function requestPanel() {
  const fixture = TestBed.createComponent(BuyerOrderChangeRequestsComponent);
  fixture.componentRef.setInput('invoiceId', 22);
  fixture.componentRef.setInput('order', { id: 5, order_number: 'STORE-5', status: OrderStatus.Pending });
  fixture.detectChanges();
  return fixture;
}

describe('buyer order change requests', () => {
  it('submits scoped units using the same key when the first response is lost', () => {
    const changeRequests = vi.fn(() => of(page));
    const submit = vi.fn()
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })))
      .mockReturnValueOnce(of(saved));
    configure({ changeRequests, submitChangeRequest: submit });
    const fixture = requestPanel();
    const panel = fixture.componentInstance;
    panel.selectItem(8);
    panel.reason.set(' An extra unit ');
    panel.quantity.set(3);
    panel.submit(new Event('submit'));
    expect(submit).not.toHaveBeenCalled();

    panel.quantity.set(1);
    panel.submit(new Event('submit'));
    expect(panel.feedback()).toBe('account.orderChanges.submitFailed');
    panel.submit(new Event('submit'));
    fixture.detectChanges();
    expect(submit).toHaveBeenNthCalledWith(1, 22, 5, {
      version: 1, request_key: expect.any(String), order_item_id: 8, quantity: 1, reason: 'An extra unit',
    });
    expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
    expect(changeRequests).toHaveBeenLastCalledWith(22, 5, 1);
    expect(fixture.nativeElement.textContent).toContain('account.orderChanges.decision.approved');
    expect(fixture.nativeElement.textContent).toContain('account.orderChanges.execution.pending');
    expect(fixture.nativeElement.textContent).toContain('account.orderChanges.refund.partial');
  });

  it('clears private history and cancels a previous invoice or buyer read', () => {
    const first = new Subject<BuyerOrderChangeOrderPage>();
    const second = new Subject<BuyerOrderChangeOrderPage>();
    const changeRequests = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const scope = configure({ changeRequests });
    const fixture = requestPanel();
    first.next(page);
    expect(fixture.componentInstance.result()?.items[0]?.id).toBe(13);

    scope.set('buyer-b-in-store-two');
    expect(fixture.componentInstance.result()).toBeNull();
    fixture.detectChanges();
    expect(first.observed).toBe(false);
    first.next(page);
    second.next({ ...page, items: [], eligible_items: [] });
    fixture.detectChanges();
    expect(fixture.componentInstance.result()?.items).toEqual([]);
    expect(fixture.componentInstance.canSubmit()).toBe(false);
  });

  it('links account request history to the exact invoice and selected seller order', () => {
    const history = vi.fn(() => of(page));
    configure({ changeRequestHistory: history });
    const fixture = TestBed.createComponent(BuyerOrderChangeHistoryComponent);
    fixture.detectChanges();

    expect(history).toHaveBeenCalledWith(1);
    const link = fixture.nativeElement.querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/account/invoices/22#order-change-requests-5');
    expect(link.textContent).toContain('STORE-5');
    expect(fixture.nativeElement.textContent).toContain('An extra unit');
    expect(fixture.nativeElement.textContent).toContain('account.orderChanges.refund.partial');
  });
});
