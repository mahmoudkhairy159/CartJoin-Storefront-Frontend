import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';

import { EngagementApi } from '@core/api/engagement.api';
import { MoneyApi } from '@core/api/money.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import { Paginated } from '@core/models/paginated.model';
import { TenantService } from '@core/tenant/tenant.service';
import { InvoiceStatus } from '@domain/enums/order-status.enum';
import { Invoice } from '@domain/models/commerce.model';
import { WalletAccount } from '@domain/models/money-loyalty.model';
import { AccountStore } from './account.store';

describe('AccountStore session isolation', () => {
  it('requests only the selected wallet page and keeps the overview account stable', () => {
    const page = (current: number): Paginated<WalletAccount> => ({
      items: [{
        public_id: 'wallet-' + current,
        currency: { id: current, code: current === 1 ? 'EGP' : 'USD' },
        available_balance: '1.00',
        held_balance: '0.00',
        posted_balance: '1.00',
        status: { value: 1, name: 'active', label: 'Active' },
      }],
      pagination: { current_page: current, last_page: 2, per_page: 15, total: 16, from: 1, to: 1 },
    });
    const walletAccounts = vi.fn().mockImplementation(({ page: current }) => of(page(current)));
    TestBed.configureTestingModule({
      providers: [
        { provide: MoneyApi, useValue: { walletAccounts } },
        { provide: TenantService, useValue: { tenantId: signal('1') } },
        { provide: OrdersApi, useValue: {} },
        { provide: EngagementApi, useValue: {} },
        { provide: TokenStorage, useValue: { read: () => null, write: () => undefined, clear: () => undefined } },
      ],
    });
    TestBed.inject(SessionStore).setCredential({ sessionId: 'wallet-buyer', token: 'wallet-session', expiresAt: Date.now() + 60_000 });
    const store = TestBed.inject(AccountStore);
    store.loadWallet();
    expect(walletAccounts).toHaveBeenCalledTimes(1);
    expect(store.primaryWallet()?.public_id).toBe('wallet-1');
    store.loadWallet(false, 2);
    expect(walletAccounts.mock.calls.map(([params]) => params.page)).toEqual([1, 2]);
    expect(store.wallets()[0]?.public_id).toBe('wallet-2');
    expect(store.primaryWallet()?.public_id).toBe('wallet-1');
  });

  it('hides the old buyer synchronously and ignores a late invoice response', () => {
    const requests = new Map<string, Subject<Paginated<Invoice>>>();
    TestBed.configureTestingModule({
      providers: [
        { provide: OrdersApi, useValue: {
          invoices: () => {
            const token = TestBed.inject(SessionStore).credential()?.token ?? '';
            const request = new Subject<Paginated<Invoice>>();
            requests.set(token, request);
            return request;
          },
        } },
        { provide: TenantService, useValue: { tenantId: signal('1') } },
        { provide: MoneyApi, useValue: {} },
        { provide: EngagementApi, useValue: {} },
        { provide: TokenStorage, useValue: { read: () => null, write: () => undefined, clear: () => undefined } },
      ],
    });

    const session = TestBed.inject(SessionStore);
    const account = TestBed.inject(AccountStore);
    const expiresAt = Date.now() + 60_000;

    session.setCredential({ sessionId: 'buyer-a', token: 'a', expiresAt });
    account.loadInvoices();
    TestBed.tick();
    requests.get('a')!.next(invoicePage(1));
    requests.get('a')!.complete();
    expect(account.latestInvoice()?.id).toBe(1);

    session.setCredential({ sessionId: 'buyer-a', token: 'a-renewed', expiresAt });
    expect(account.latestInvoice()?.id).toBe(1);
    account.loadInvoices(true);

    session.clear();
    expect(account.invoices()).toEqual([]);
    session.setCredential({ sessionId: 'buyer-b', token: 'b', expiresAt });
    account.loadInvoices();

    requests.get('a-renewed')!.next(invoicePage(2));
    expect(account.invoices()).toEqual([]);
    expect(account.invoicesLoading()).toBe(true);

    requests.get('b')!.next(invoicePage(3));
    requests.get('b')!.complete();
    expect(account.latestInvoice()?.id).toBe(3);
    expect(account.invoicesLoading()).toBe(false);
  });
});

function invoicePage(id: number): Paginated<Invoice> {
  return {
    items: [{
      id,
      invoice_number: `INV-${id}`,
      status: InvoiceStatus.Issued,
      status_label: 'Issued',
      subtotal: '1.00',
      discount_total: '0.00',
      tax_total: '0.00',
      shipping_total: '0.00',
      grand_total: '1.00',
      created_at: '2026-11-19',
    }],
    pagination: { total: 1, per_page: 25, current_page: 1, last_page: 1, from: 1, to: 1 },
  };
}
