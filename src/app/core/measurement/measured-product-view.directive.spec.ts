import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MeasuredProductViewDirective } from './measured-product-view.directive';
import { ShoppingMeasurementStore } from './shopping-measurement.store';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';
@Component({
  imports: [MeasuredProductViewDirective],
  template: '<div [appMeasuredProductView]="product()">Product</div>',
})
class Host {
  readonly product = signal(7);
}
describe('Reported visible product display', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('reports only visible rendered products, cancels replaced products and excludes design previews', async () => {
    let callback: (entries: any[]) => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(fn: any) {
          callback = fn;
        }
        observe() {}
        disconnect() {
          disconnect();
        }
      },
    );
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const preview = signal<string | null>(null),
      measurement = { showProduct: vi.fn(), clearProduct: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: ShoppingMeasurementStore, useValue: measurement },
        { provide: StorefrontDesignPreviewService, useValue: { state: preview.asReadonly() } },
      ],
    });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await Promise.resolve();
    expect(measurement.showProduct).not.toHaveBeenCalled();
    callback([{ isIntersecting: true, intersectionRatio: 1 }]);
    expect(measurement.showProduct).toHaveBeenCalledWith(7);
    fixture.componentInstance.product.set(8);
    fixture.detectChanges();
    await Promise.resolve();
    expect(measurement.clearProduct).toHaveBeenCalledWith(7);
    preview.set('applied');
    fixture.detectChanges();
    expect(disconnect).toHaveBeenCalled();
    measurement.showProduct.mockClear();
    callback([{ isIntersecting: true, intersectionRatio: 1 }]);
    expect(measurement.showProduct).not.toHaveBeenCalled();
    fixture.destroy();
  });
});
