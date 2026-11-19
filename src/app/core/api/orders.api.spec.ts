import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';

import { ApiClient } from './api-client.service';
import { OrdersApi } from './orders.api';

describe('OrdersApi purchase history', () => {
  it('uses total_pages from the payment ledger and preserves the requested page', async () => {
    const get = vi.fn(() =>
      of({
        data: [{ id: 12 }],
        pagination: { total: 26, per_page: 25, current_page: 2, total_pages: 2 },
      }),
    );
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: { get } }] });

    const result = await firstValueFrom(
      TestBed.inject(OrdersApi).payments({ page: 2, per_page: 25 }),
    );

    expect(result.items.map(({ id }) => id)).toEqual([12]);
    expect(result.pagination).toEqual({
      total: 26,
      per_page: 25,
      current_page: 2,
      last_page: 2,
      from: null,
      to: null,
    });
    expect(get).toHaveBeenCalledWith(
      'payments',
      expect.objectContaining({ params: { page: 2, per_page: 25 } }),
    );
  });

  it('rejects a missing refund response and accepts a real empty credit note page', async () => {
    const get = vi.fn((path: string) =>
      of(
        path === 'refunds'
          ? undefined
          : {
              data: [],
              pagination: {
                total: 0,
                per_page: 10,
                current_page: 1,
                last_page: 1,
                from: null,
                to: null,
              },
            },
      ),
    );
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: { get } }] });
    const api = TestBed.inject(OrdersApi);

    await expect(firstValueFrom(api.refunds())).rejects.toThrow('missing its page');
    await expect(firstValueFrom(api.creditNotes())).resolves.toMatchObject({
      items: [],
      pagination: { last_page: 1 },
    });
  });
});
