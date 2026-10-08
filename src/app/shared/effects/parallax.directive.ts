import { Directive, ElementRef, effect, inject, input, numberAttribute } from '@angular/core';

import { prefersReducedMotion } from './motion.util';
import { ScrollService } from './scroll.service';

/**
 * `[appParallax]` — `translateY(scrollY * parallaxSpeed)` driven by the shared
 * `ScrollService` (one rAF scroll listener for the whole page). Elements
 * outside the viewport are left alone. No-op under reduced motion.
 */
@Directive({ selector: '[appParallax]' })
export class ParallaxDirective {
  readonly parallaxSpeed = input(0.12, { transform: numberAttribute });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly scroll = inject(ScrollService);
  private readonly reduced = prefersReducedMotion();

  constructor() {
    effect(() => {
      const y = this.scroll.y();
      const speed = this.parallaxSpeed();
      if (this.reduced) {
        return;
      }
      const rect = this.host.getBoundingClientRect();
      const viewport = this.host.ownerDocument.defaultView?.innerHeight ?? 0;
      if (rect.bottom < -viewport || rect.top > viewport * 2) {
        return;
      }
      this.host.style.transform = `translateY(${(y * speed).toFixed(2)}px)`;
    });
  }
}
