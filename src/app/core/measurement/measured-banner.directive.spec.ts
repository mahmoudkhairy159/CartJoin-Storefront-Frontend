import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';
import { Banner } from '@domain/models/storefront.model';
import { MeasuredBannerDirective } from './measured-banner.directive';
import { ShoppingMeasurementStore } from './shopping-measurement.store';

@Component({
  imports: [MeasuredBannerDirective],
  template: '<div [appMeasuredBanner]="banner()"><a href="/shop">Open banner</a></div>',
})
class Host {
  readonly banner = signal<Banner>({ id: 7, placement: 'homepage_promo' });
}

describe('MeasuredBannerDirective', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('requires a visible tab, positive viewport intersection and a current grant, and excludes previews', () => {
    let show: (ratio: number) => void = () => {};
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          show = (ratio) =>
            callback(
              [
                {
                  isIntersecting: ratio > 0,
                  intersectionRatio: ratio,
                } as IntersectionObserverEntry,
              ],
              this as unknown as IntersectionObserver,
            );
        }
        observe = observe;
        disconnect = disconnect;
      },
    );
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 400, 300),
    );

    const journey = signal<string | undefined>(undefined);
    const preview = signal<string | null>(null);
    const trackBanner = vi.fn().mockReturnValue(true);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ShoppingMeasurementStore,
          useValue: { headers: () => ({ 'X-Shopping-Journey': journey() }), trackBanner },
        },
        { provide: StorefrontDesignPreviewService, useValue: { state: preview.asReadonly() } },
      ],
    });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    expect(observe).not.toHaveBeenCalled();

    journey.set('current-grant');
    fixture.detectChanges();
    expect(observe).toHaveBeenCalledOnce();
    show(0.5);
    expect(trackBanner).not.toHaveBeenCalled();

    show(0);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(trackBanner).not.toHaveBeenCalled();

    show(0.5);
    expect(trackBanner).toHaveBeenCalledWith(7, 'homepage_promo', expect.any(String), 'impression');
    fixture.componentInstance.banner.update((banner) => ({ ...banner, title: 'Same display' }));
    fixture.detectChanges();
    show(0);
    show(1);
    expect(trackBanner).toHaveBeenCalledOnce();

    const directive = fixture.debugElement
      .query(By.directive(MeasuredBannerDirective))
      .injector.get(MeasuredBannerDirective);
    const anchor = fixture.nativeElement.querySelector('a') as HTMLAnchorElement;
    const activation = {
      target: anchor,
      button: 0,
      type: 'click',
      isTrusted: true,
    } as unknown as MouseEvent;
    directive.activate(activation);
    directive.activate(activation);
    const view = trackBanner.mock.calls[0]?.[2];
    expect(trackBanner).toHaveBeenLastCalledWith(7, 'homepage_promo', view, 'click');
    expect(trackBanner).toHaveBeenCalledTimes(2);

    preview.set('applied');
    fixture.detectChanges();
    expect(disconnect).toHaveBeenCalledOnce();
    show(1);
    directive.activate(activation);
    expect(trackBanner).toHaveBeenCalledTimes(2);

    journey.set(undefined);
    preview.set(null);
    fixture.detectChanges();
    expect(observe).toHaveBeenCalledOnce();
  });
});
