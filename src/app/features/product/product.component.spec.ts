import { PLATFORM_ID, Signal, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';

import { ApiClient } from '@core/api/api-client.service';
import { CatalogApi } from '@core/api/catalog.api';
import { SessionStore } from '@core/auth/session.store';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { BuyerPriceService } from '@core/state/buyer-price.service';
import { CartStore } from '@core/state/cart.store';
import { FeatureAccessStore } from '@core/state/feature-access.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { BuyerDisplayQuote, Product } from '@domain/models/catalog.model';
import { DrawerService, GuestSheetService, LightboxService } from '@shared/components';
import { ProductComponent } from './product.component';

describe('ProductComponent quantity pricing', () => {
  it('allows a quantity above the flash allocation and displays its regular quote', () => {
    const now = Date.now();
    const evaluatedAt = new Date(now).toISOString();
    const endsAt = new Date(now + 60_000).toISOString();
    const product: Product = {
      id: 10,
      slug: 'linen-shirt',
      name: 'Linen Shirt',
      currency: 'EGP',
      variants: [
        {
          id: 42,
          sku: 'LINEN',
          price: '100.00',
          quantity_available: 8,
          flash_sale: {
            id: 20,
            slug: 'daily-offer',
            name: 'Daily offer',
            starts_at: new Date(now - 60_000).toISOString(),
            ends_at: endsAt,
            server_time: evaluatedAt,
            regular_price: '100.00',
            sale_price: '70.00',
            stock_limit: 5,
            remaining_stock: 1,
            per_buyer_limit: 1,
            availability: 'available',
          },
        },
      ],
    };
    const paramMap = convertToParamMap({ slug: product.slug });
    const queryParamMap = convertToParamMap({});
    const emptyPage = { items: [], pagination: { current_page: 1, last_page: 1, total: 0 } };
    const fixture = TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: PLATFORM_ID, useValue: 'server' },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap, queryParamMap },
            paramMap: of(paramMap),
            queryParamMap: of(queryParamMap),
          },
        },
        {
          provide: CatalogApi,
          useValue: {
            product: () => of(product),
            trackView: () => of(undefined),
            reviewSummary: () => of(undefined),
            questions: () => of(emptyPage),
            reviews: () => of(emptyPage),
            boughtTogether: () => of([]),
            related: () => of([]),
          },
        },
        {
          provide: BuyerPriceService,
          useValue: {
            watch: (variant: Signal<number | undefined>, options: { quantity: Signal<number> }) =>
              computed<BuyerDisplayQuote | null>(() => {
                const variantId = variant();
                const quantity = options.quantity();
                if (!variantId) return null;
                const flash = quantity === 1;
                return {
                  variant_id: variantId,
                  quantity,
                  payable_unit_amount: flash ? '70.00' : '100.00',
                  payable_currency: 'EGP',
                  display_unit_amount: null,
                  display_currency: null,
                  evaluated_at: evaluatedAt,
                  flash_applied: flash,
                  flash_ends_at: flash ? endsAt : null,
                };
              }),
          },
        },
        { provide: PreferencesStore, useValue: { language: () => 'en', currencyId: () => null } },
        { provide: SessionStore, useValue: { isAuthenticated: signal(true), customer: signal({ id: 7, name: 'Buyer' }) } },
        { provide: CartStore, useValue: { purchasesPaused: signal(false) } },
        { provide: FeatureAccessStore, useValue: { scope: () => null } },
        { provide: StorefrontSettingsStore, useValue: { design: () => undefined, previewBanners: () => undefined, flashSalesAvailable: () => true } },
        { provide: WishlistStore, useValue: {} },
        { provide: ApiClient, useValue: {} },
        { provide: ToastService, useValue: {} },
        { provide: DrawerService, useValue: {} },
        { provide: GuestSheetService, useValue: {} },
        { provide: LightboxService, useValue: {} },
      ],
    })
      .overrideComponent(ProductComponent, {
        set: { template: '', imports: [], providers: [] },
      })
      .createComponent(ProductComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;

    expect(page.flashOffer()?.remaining_stock).toBe(1);
    expect(page.price()).toBe('70.00');

    page.step(1);

    expect(page.quantity()).toBe(2);
    expect(page.flashOffer()).toBeNull();
    expect(page.price()).toBe('100.00');

    page.step(100);
    expect(page.quantity()).toBe(8);
  });
});
