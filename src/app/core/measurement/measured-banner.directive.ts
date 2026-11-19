import { DOCUMENT, Directive, ElementRef, computed, effect, inject, input } from '@angular/core';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';
import { Banner } from '@domain/models/storefront.model';
import { ShoppingMeasurementStore } from './shopping-measurement.store';

@Directive({
  selector: '[appMeasuredBanner]',
  host: { '(click)': 'activate($event)', '(auxclick)': 'activate($event)' },
})
export class MeasuredBannerDirective {
  readonly banner = input.required<Banner>({ alias: 'appMeasuredBanner' });
  private readonly id = computed(() => this.banner().id);
  private readonly placement = computed(() => this.banner().placement);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly measurement = inject(ShoppingMeasurementStore);
  private readonly preview = inject(StorefrontDesignPreviewService);
  private readonly journey = computed(() => this.measurement.headers()['X-Shopping-Journey']);
  private report?: (event: 'impression' | 'click') => void;

  constructor() {
    effect((cleanup) => {
      const id = this.id();
      const placement = this.placement();
      const journey = this.journey();
      if (this.preview.state() || !journey || !Number.isSafeInteger(id) || id < 1) return;
      if (typeof crypto === 'undefined' || typeof crypto.randomUUID !== 'function') return;

      const viewId = crypto.randomUUID();
      let intersecting = false;
      let impressed = false;
      let clicked = false;
      let active = true;

      const report = (event: 'impression' | 'click') => {
        if (!active || this.preview.state() || this.document.visibilityState !== 'visible') return;
        if (this.measurement.headers()['X-Shopping-Journey'] !== journey) return;
        if (event === 'impression' ? impressed : clicked) return;

        if (this.measurement.trackBanner(id, placement, viewId, event)) {
          impressed = true;
          if (event === 'click') clicked = true;
        }
      };
      this.report = report;

      const checkVisibility = () => {
        if (intersecting && this.inViewport(this.element.nativeElement)) report('impression');
      };

      const observer =
        typeof IntersectionObserver === 'undefined'
          ? undefined
          : new IntersectionObserver(
              (entries) => {
                const entry = entries.at(-1);
                intersecting = !!entry?.isIntersecting && entry.intersectionRatio > 0;
                checkVisibility();
              },
              { threshold: [0, Number.EPSILON] },
            );
      observer?.observe(this.element.nativeElement);
      this.document.addEventListener('visibilitychange', checkVisibility);

      cleanup(() => {
        active = false;
        observer?.disconnect();
        this.document.removeEventListener('visibilitychange', checkVisibility);
        this.report = undefined;
      });
    });
  }

  activate(event: MouseEvent): void {
    if (!this.report || event.defaultPrevented || !event.isTrusted) return;
    if (event.button !== (event.type === 'auxclick' ? 1 : 0)) return;
    const host = this.element.nativeElement;
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (anchor instanceof HTMLElement && host.contains(anchor) && this.inViewport(anchor)) {
      this.report('click');
    }
  }

  private inViewport(element: HTMLElement): boolean {
    if (element.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false) {
      return false;
    }
    const { top, right, bottom, left, width, height } = element.getBoundingClientRect();
    const viewport = this.document.documentElement;
    return (
      width > 0 &&
      height > 0 &&
      right > 0 &&
      bottom > 0 &&
      top < viewport.clientHeight &&
      left < viewport.clientWidth
    );
  }
}
