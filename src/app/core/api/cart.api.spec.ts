import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';

import { ApiClient } from './api-client.service';
import { CartApi } from './cart.api';

describe('CartApi loyalty redemption', () => {
  it('sends the idempotency key in the body (and keeps the header), as the backend requires', async () => {
    const put = vi.fn(() => of({ id: 1 }));
    const get = vi.fn(() => of({ id: 1 }));
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: { put, get } }] });

    await firstValueFrom(
      TestBed.inject(CartApi).applyLoyalty(
        250,
        'checksum-1',
        '550e8400-e29b-41d4-a716-446655440000',
      ),
    );

    expect(put).toHaveBeenCalledWith(
      'cart/loyalty-redemption',
      {
        points_requested: 250,
        policy_checksum: 'checksum-1',
        idempotency_key: '550e8400-e29b-41d4-a716-446655440000',
      },
      { headers: { 'Idempotency-Key': '550e8400-e29b-41d4-a716-446655440000' } },
    );
  });

  it('sends the gift card requested_amount as a decimal string', async () => {
    const post = vi.fn(() => of({ id: 1 }));
    const get = vi.fn(() => of({ id: 1 }));
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: { post, get } }] });

    await firstValueFrom(TestBed.inject(CartApi).applyGiftCard('GC-1234-5678', '250.00'));

    expect(post).toHaveBeenCalledWith('cart/gift-cards', {
      code: 'GC-1234-5678',
      requested_amount: '250.00',
    });
  });
});
