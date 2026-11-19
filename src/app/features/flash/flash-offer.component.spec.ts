import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';

import { I18nService } from '@core/i18n/i18n.service';
import { FlashOfferComponent } from './flash-offer.component';

describe('Flash offer links', () => {
  it('links the exact offered variant with the campaign currency and no false scarcity for an uncapped offer', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideTranslateService({ lang: 'en' }), {
        provide: I18nService,
        useValue: { language: () => 'en' },
      }],
    });
    const fixture = TestBed.createComponent(FlashOfferComponent);
    fixture.componentRef.setInput('item', {
      variant_id: 77,
      product_slug: 'ceramics',
      product_name: 'Ceramics',
      sale_price: '10.50',
      regular_price: '15.00',
      currency: 'USD',
      stock_limit: null,
      remaining_stock: null,
      availability: 'available',
    });
    fixture.detectChanges();

    const offer: HTMLElement = fixture.nativeElement;
    expect(offer.querySelector('a')?.getAttribute('href')).toBe('/product/ceramics?variant=77');
    expect(offer.textContent).toContain('10.5 USD');
    expect(offer.textContent).not.toContain('product.left');
  });
});
