import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';

import { SessionStore } from '@core/auth/session.store';
import { I18nService } from '@core/i18n/i18n.service';
import { ToastService } from '@core/notifications/toast.service';
import { BuyerPriceService } from '@core/state/buyer-price.service';
import { CartStore } from '@core/state/cart.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { FlashSaleItem } from '@domain/models/catalog.model';
import { GuestSheetService } from '@shared/components/guest-sheet/guest-sheet.service';
import { FlashOfferComponent } from './flash-offer.component';

const uncappedOffer: FlashSaleItem = {
  variant_id: 77,
  product_id: 10,
  product_slug: 'ceramics',
  product_name: 'Ceramics',
  sale_price: '10.50',
  regular_price: '15.00',
  stock_limit: null,
  remaining_stock: null,
  availability: 'available',
};

function renderOffer(
  item = uncappedOffer,
  { campaignLive = true, authenticated = true, flashApplied = false } = {},
) {
  const add = vi.fn(() => of(undefined));
  const toggle = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideTranslateService({ lang: 'en' }),
      { provide: I18nService, useValue: { language: () => 'en' } },
      { provide: SessionStore, useValue: { isAuthenticated: signal(authenticated) } },
      { provide: BuyerPriceService, useValue: { watch: () => signal({ flash_applied: flashApplied }) } },
      { provide: CartStore, useValue: { add, items: signal([]), purchasesPaused: signal(false) } },
      { provide: WishlistStore, useValue: { has: () => false, addMessageKey: () => null, toggle } },
      { provide: GuestSheetService, useValue: { show: vi.fn() } },
      { provide: ToastService, useValue: { show: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(FlashOfferComponent);
  fixture.componentRef.setInput('item', item);
  fixture.componentRef.setInput('campaignCurrency', 'USD');
  fixture.componentRef.setInput('campaignLive', campaignLive);
  fixture.detectChanges();

  return { offer: fixture.nativeElement as HTMLElement, add, toggle };
}

describe('Flash offer cards', () => {
  it('links the exact offered variant with the campaign currency and no false scarcity for an uncapped offer', () => {
    const { offer } = renderOffer();
    expect(offer.querySelector('a')?.getAttribute('href')).toBe('/product/ceramics?variant=77');
    expect(offer.textContent).toContain('10.50 USD');
    expect(offer.textContent).toContain('15.00 USD');
    expect(offer.textContent).not.toContain('product.left');
  });

  it('adds the offered variant to the cart and wishlist even when another variant comes first', () => {
    const { offer, add, toggle } = renderOffer({
      ...uncappedOffer,
      product: {
        id: 10,
        slug: 'ceramics',
        name: 'Ceramics',
        variants: [
          { id: 32, sku: 'CERAMICS-SMALL', price: '12.00' },
          { id: 77, sku: 'CERAMICS-LARGE', price: '15.00' },
        ],
      },
    });

    offer.querySelector<HTMLButtonElement>('button.wish')?.click();
    offer.querySelector<HTMLButtonElement>('button.quick')?.click();
    expect(toggle).toHaveBeenCalledExactlyOnceWith(77);
    expect(add).toHaveBeenCalledExactlyOnceWith(77);
  });

  it('blocks quick add before a campaign starts', () => {
    const { offer } = renderOffer(uncappedOffer, { campaignLive: false });

    expect(offer.querySelector('button.quick:not(:disabled)')).toBeNull();
  });

  it('blocks quick add when the offer has sold out', () => {
    const { offer } = renderOffer({
      ...uncappedOffer,
      sale_price: null,
      stock_limit: 10,
      remaining_stock: 0,
      availability: 'sold_out',
    });

    expect(offer.querySelector('button.quick:not(:disabled)')).toBeNull();
  });

  it('prompts guests to sign in before adding an offer with a per-buyer limit', () => {
    const { offer } = renderOffer({ ...uncappedOffer, per_buyer_limit: 1 }, { authenticated: false });

    expect(offer.querySelector('button.quick')).toBeNull();
    expect(offer.querySelector('a.quick')?.getAttribute('href')).toMatch(/^\/auth\/sign-in(?:\?|$)/);
  });

  it('enables a buyer-limited quick add only when the buyer quote applies the discount', () => {
    const item = { ...uncappedOffer, per_buyer_limit: 1 };
    const { offer } = renderOffer(item);
    expect(offer.querySelector('button.quick:not(:disabled)')).toBeNull();
  });

  it('adds a buyer-limited offer when the buyer quote applies the discount', () => {
    const { offer, add } = renderOffer({ ...uncappedOffer, per_buyer_limit: 1 }, { flashApplied: true });
    offer.querySelector<HTMLButtonElement>('button.quick')?.click();
    expect(add).toHaveBeenCalledExactlyOnceWith(77);
  });
});
