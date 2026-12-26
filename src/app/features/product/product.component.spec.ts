import { HttpContext } from '@angular/common/http';
import { PLATFORM_ID, Signal, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, TitleStrategy, convertToParamMap } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject, of, throwError } from 'rxjs';

import { ApiClient } from '@core/api/api-client.service';
import { CatalogApi } from '@core/api/catalog.api';
import { SessionStore } from '@core/auth/session.store';
import { TranslatedTitleStrategy } from '@core/i18n/translated-title.strategy';
import { INLINE_READ_ERRORS } from '@core/interceptors/error.interceptor';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { StorefrontRedirectService } from '@core/seo/storefront-redirect.service';
import { BuyerPriceService } from '@core/state/buyer-price.service';
import { CartStore } from '@core/state/cart.store';
import { FeatureAccessStore } from '@core/state/feature-access.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { BuyerDisplayQuote, Product } from '@domain/models/catalog.model';
import { DrawerService, GuestSheetService, LightboxService } from '@shared/components';
import { ProductComponent } from './product.component';

describe('ProductComponent', () => {
  function createPage(...responses: (number | null)[]) {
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
    const language = signal('en');
    const flashSalesAvailable = signal(true);
    const follow = vi.fn(() => of('missing'));
    const readProduct = vi.fn((_slug: string, _context: HttpContext) => {
      const status = responses.shift();
      return status == null ? of(product) : throwError(() => ({ status }));
    });
    const fixture = TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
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
            product: readProduct,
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
        { provide: PreferencesStore, useValue: { language, currencyId: () => null } },
        { provide: StorefrontRedirectService, useValue: { follow } },
        { provide: SessionStore, useValue: { isAuthenticated: signal(true), customer: signal({ id: 7, name: 'Buyer' }) } },
        { provide: CartStore, useValue: { purchasesPaused: signal(false) } },
        { provide: FeatureAccessStore, useValue: { scope: () => null } },
        { provide: StorefrontSettingsStore, useValue: { design: () => undefined, previewBanners: () => undefined, flashSalesAvailable } },
        { provide: WishlistStore, useValue: {} },
        { provide: ApiClient, useValue: {} },
        { provide: ToastService, useValue: { show: vi.fn() } },
        { provide: GuestSheetService, useValue: {} },
      ],
    })
      .overrideComponent(ProductComponent, {
        set: { template: '<ng-template #sizeGuide>Sizes</ng-template>', imports: [], providers: [] },
      })
      .createComponent(ProductComponent);
    const title = vi.spyOn(TestBed.inject(TitleStrategy) as TranslatedTitleStrategy, 'setResolvedTitle');
    fixture.detectChanges();
    return { page: fixture.componentInstance, fixture, follow, language, readProduct, flashSalesAvailable, title };
  }

  it.each([0, 408, 429, 500, 502])('does not report a transient %i as a missing product', (status) => {
    const { page, follow, readProduct } = createPage(status);
    expect(page.loading()).toBe(false);
    expect(page.product()).toBeNull();
    expect(page.notFound()).toBe(false);
    expect(follow).not.toHaveBeenCalled();
    expect(page.canRetry()).toBe(true);
    page.retry();
    expect(readProduct).toHaveBeenCalledTimes(2);
    expect(readProduct).toHaveBeenLastCalledWith('linen-shirt', expect.any(HttpContext));
    expect(readProduct.mock.calls[1]?.[1].get(INLINE_READ_ERRORS)).toBe(true);
    expect(page.product()?.id).toBe(10);
    expect(page.canRetry()).toBe(false);
  });

  it.each([401, 403, 404, 410])('removes previously visible product data on a %i', (status) => {
    const { page, fixture, language, follow, title } = createPage(null, status);
    expect(page.product()?.id).toBe(10);
    language.set('ar');
    fixture.detectChanges();
    expect(page.product()).toBeNull();
    expect(page.notFound()).toBe(true);
    expect(page.canRetry()).toBe(false);
    expect(follow).toHaveBeenCalledTimes(status === 404 ? 1 : 0);
    expect(title).toHaveBeenLastCalledWith('');
  });

  it.each([403, 404, 410])('clears product content and title when an offer refresh returns %i', (status) => {
    const { page, fixture, flashSalesAvailable, title, readProduct, follow } = createPage(null, status);
    expect(page.product()?.id).toBe(10);
    flashSalesAvailable.set(false);
    fixture.detectChanges();
    expect(page.product()).toBeNull();
    expect(page.notFound()).toBe(true);
    expect(readProduct.mock.calls[1]?.[1]?.get(INLINE_READ_ERRORS)).toBe(true);
    expect(follow).toHaveBeenCalledTimes(status === 404 ? 1 : 0);
    expect(title).toHaveBeenLastCalledWith('');
  });

  it('cancels an old offer read before reloading the product for a new language', () => {
    const { page, fixture, flashSalesAvailable, language, readProduct } = createPage();
    const pending = new Subject<Product>();
    readProduct.mockReturnValueOnce(pending);
    flashSalesAvailable.set(false);
    fixture.detectChanges();
    expect(pending.observed).toBe(true);
    language.set('ar');
    fixture.detectChanges();
    expect(pending.observed).toBe(false);
    pending.error({ status: 403 });
    expect(page.product()?.id).toBe(10);
    expect(page.notFound()).toBe(false);
  });

  it('dismisses the gallery and size guide when access is withdrawn', () => {
    const { page, fixture, flashSalesAvailable } = createPage(null, 403);
    const lightbox = TestBed.inject(LightboxService);
    const drawer = TestBed.inject(DrawerService);
    page.openImage('/linen.webp');
    page.openSizeGuide();
    expect(lightbox.isOpen()).toBe(true);
    expect(drawer.isOpen()).toBe(true);

    flashSalesAvailable.set(false);
    fixture.detectChanges();
    expect(lightbox.isOpen()).toBe(false);
    expect(drawer.isOpen()).toBe(false);
  });

  it('keeps an existing product visible when a background refresh fails', () => {
    const { page, fixture, language, readProduct } = createPage(null, 500);
    language.set('ar');
    fixture.detectChanges();
    expect(page.product()?.id).toBe(10);
    expect(page.notFound()).toBe(false);
    expect(page.canRetry()).toBe(false);
    expect(readProduct).toHaveBeenCalledTimes(2);
    expect(TestBed.inject(ToastService).show).toHaveBeenCalledWith('errors.generic', { tone: 'danger' });
  });

  it('allows a quantity above the flash allocation and displays its regular quote', () => {
    const { page } = createPage();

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
