import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Observable, Subject, of } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { AccountApi } from '@core/api/account.api';
import { CheckoutApi } from '@core/api/checkout.api';
import { MoneyApi } from '@core/api/money.api';
import { I18nService } from '@core/i18n/i18n.service';
import { Paginated } from '@core/models/paginated.model';
import { GiftCardOffer } from '@domain/models/money-loyalty.model';
import { AccountStore } from '../../account.store';
import { GiftCardBuyComponent } from './gift-card-buy.component';

it('keeps the purchase form and recipient while fetching a new offer page', () => {
  const page = (current_page: number, name: string): Paginated<GiftCardOffer> => ({
    items: [{ public_id: String(current_page), name, amount: '50.00', currency_id: 1, currency_code: 'USD' }],
    pagination: { current_page, last_page: 2, total: 21, per_page: 20, from: current_page, to: current_page },
  });
  const later = new Subject<Paginated<GiftCardOffer>>();
  const giftCardOffers = vi.fn(({ page: number }) => number === 1 ? of(page(1, 'Starter gift card')) : later);
  const addresses = vi.fn(() => of([{ id: 9, address_line_1: 'Address', is_default_billing: true }]));
  const paymentMethods = vi.fn(() => of([{ provider: 'paymob', label: 'Online payment' }]));
  TestBed.configureTestingModule({
    imports: [GiftCardBuyComponent],
    providers: [
      provideRouter([]),
      provideTranslateService(),
      { provide: I18nService, useValue: { language: () => 'en' } },
      { provide: AccountStore, useValue: { scope: () => 'buyer:1', request: <T>(stream: Observable<T>) => stream } },
      { provide: AccountApi, useValue: { addresses } },
      { provide: CheckoutApi, useValue: { paymentMethods } },
      { provide: MoneyApi, useValue: { giftCardOffers } },
    ],
  });
  const fixture = TestBed.createComponent(GiftCardBuyComponent);
  fixture.detectChanges();
  const component = fixture.componentInstance;
  component.form.controls.email.setValue('recipient@example.test');
  component.load(2);
  fixture.detectChanges();

  expect(fixture.nativeElement.textContent).toContain('Starter gift card');
  expect(fixture.nativeElement.querySelector('app-skeleton')).toBeNull();
  expect(fixture.nativeElement.querySelector('fieldset').disabled).toBe(true);
  expect(giftCardOffers).toHaveBeenLastCalledWith({ page: 2, per_page: 20 });
  expect(addresses).toHaveBeenCalledTimes(1);
  expect(paymentMethods).toHaveBeenCalledTimes(1);

  later.next(page(2, 'Next gift card'));
  later.complete();
  fixture.detectChanges();

  expect(fixture.nativeElement.textContent).toContain('Next gift card');
  expect(component.form.controls.offer.value).toBe('2');
  expect(component.form.controls.email.value).toBe('recipient@example.test');
});
