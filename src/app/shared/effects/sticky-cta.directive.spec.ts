import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StickyCtaDirective } from './sticky-cta.directive';

@Component({ imports: [StickyCtaDirective], template: '<div appStickyCta (stickyChange)="visible = $event">Buy</div>' })
class Host { visible = false; }

describe('Sticky purchase bar footer access', () => {
  afterEach(() => { vi.unstubAllGlobals(); document.querySelector('app-footer')?.remove(); });

  it('keeps footer controls uncovered even when the buy row observer updates later, then restores the bar above the footer', () => {
    const callbacks: ((entries: any[]) => void)[] = [];
    const observers: { observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
    vi.stubGlobal('IntersectionObserver', class {
      observe = vi.fn(); disconnect = vi.fn();
      constructor(callback: (entries: any[]) => void) { callbacks.push(callback); observers.push(this); }
    });
    const footer = document.createElement('app-footer');
    footer.innerHTML = '<footer><button>Manage shopping measurement</button></footer>';
    document.body.append(footer);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    expect(observers[1]!.observe).toHaveBeenCalledWith(footer.querySelector('footer'));
    callbacks[0]!([{ isIntersecting: false, boundingClientRect: { top: -200 } }]);
    expect(fixture.componentInstance.visible).toBe(true);
    callbacks[1]!([{ isIntersecting: true }]);
    expect(fixture.componentInstance.visible).toBe(false);
    callbacks[0]!([{ isIntersecting: false, boundingClientRect: { top: -300 } }]);
    expect(fixture.componentInstance.visible).toBe(false);
    callbacks[1]!([{ isIntersecting: false }]);
    expect(fixture.componentInstance.visible).toBe(true);
    callbacks[0]!([{ isIntersecting: true, boundingClientRect: { top: 100 } }]);
    expect(fixture.componentInstance.visible).toBe(false);
    fixture.destroy();
    for (const observer of observers) expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it('does not show the bar below the initial buy row when there is no footer', () => {
    let callback: (entries: any[]) => void = () => {};
    vi.stubGlobal('IntersectionObserver', class {
      constructor(fn: (entries: any[]) => void) { callback = fn; }
      observe() {} disconnect() {}
    });
    const fixture = TestBed.createComponent(Host); fixture.detectChanges();
    callback([{ isIntersecting: false, boundingClientRect: { top: 900 } }]);
    expect(fixture.componentInstance.visible).toBe(false);
    fixture.destroy();
  });
});
