import { Directive, ElementRef, inject } from '@angular/core';

import { hasFinePointer, prefersReducedMotion } from './motion.util';

/**
 * `[appMagnetic]` — the host drifts toward the cursor while it is inside the
 * element's box (`translate: dx*.18 dy*.25`) and snaps back on leave. Fine
 * pointers only; a no-op under reduced motion.
 */
@Directive({
  selector: '[appMagnetic]',
  host: {
    '(pointermove)': 'onMove($event)',
    '(pointerleave)': 'reset()',
    '(pointercancel)': 'reset()',
  },
})
export class MagneticDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly active = hasFinePointer() && !prefersReducedMotion();

  onMove(event: PointerEvent): void {
    if (!this.active) {
      return;
    }
    const rect = this.host.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    this.host.style.translate = `${(dx * 0.18).toFixed(2)}px ${(dy * 0.25).toFixed(2)}px`;
  }

  reset(): void {
    this.host.style.translate = '';
  }
}
