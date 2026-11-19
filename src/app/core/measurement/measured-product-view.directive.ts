import { DOCUMENT } from '@angular/common';
import { Directive, ElementRef, effect, inject, input } from '@angular/core';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';
import { ShoppingMeasurementStore } from './shopping-measurement.store';
/** A reported visible display, never a claim of human attention or a recommendation counter. */
@Directive({ selector: '[appMeasuredProductView]' })
export class MeasuredProductViewDirective {
  readonly product = input.required<number>({ alias: 'appMeasuredProductView' });
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly measurement = inject(ShoppingMeasurementStore);
  private readonly preview = inject(StorefrontDesignPreviewService);
  constructor() {
    effect((cleanup) => {
      const id = this.product(),
        preview = this.preview.state();
      if (preview || !Number.isSafeInteger(id) || id < 1) return;
      let disposed = false,
        inView = false;
      let observer: IntersectionObserver | undefined;
      const update = () => {
        if (disposed) return;
        if (inView && this.document.visibilityState === 'visible') this.measurement.showProduct(id);
        else this.measurement.clearProduct(id);
      };
      const visibility = () => update();
      this.document.addEventListener('visibilitychange', visibility);
      queueMicrotask(() => {
        if (disposed) return;
        if (typeof IntersectionObserver === 'undefined') return;
        observer = new IntersectionObserver((entries) => {
          inView = entries.some((e) => e.isIntersecting && e.intersectionRatio > 0);
          update();
        });
        observer.observe(this.element.nativeElement);
      });
      cleanup(() => {
        disposed = true;
        observer?.disconnect();
        this.document.removeEventListener('visibilitychange', visibility);
        this.measurement.clearProduct(id);
      });
    });
  }
}
