import { Directive, ElementRef, OnInit, inject } from '@angular/core';

import { hasFinePointer, prefersReducedMotion } from './motion.util';

/**
 * `[appTilt]` — 3-D tilt (perspective 900px, rotateX ±14°, rotateY ±16°,
 * translateZ 6px) following the pointer, with `--gx` / `--gy` driving the
 * radial highlight of an optional `.glare` child. Used on wallet and gift
 * cards. The directive styles itself and the glare inline so no global CSS
 * is required. Fine pointers only; no-op under reduced motion.
 */
@Directive({
  selector: '[appTilt]',
  host: {
    '(pointermove)': 'onMove($event)',
    '(pointerleave)': 'reset()',
    '(pointercancel)': 'reset()',
  },
})
export class TiltDirective implements OnInit {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly active = hasFinePointer() && !prefersReducedMotion();

  ngOnInit(): void {
    if (!this.active) {
      return;
    }
    const style = this.host.style;
    style.transformStyle = 'preserve-3d';
    style.willChange = 'transform';
    style.transition = 'transform 0.6s var(--ease), box-shadow 0.6s';
    if (getComputedStyle(this.host).position === 'static') {
      style.position = 'relative';
    }
    const glare = this.host.querySelector<HTMLElement>('.glare');
    if (glare) {
      const g = glare.style;
      g.position = 'absolute';
      g.inset = '0';
      g.borderRadius = 'inherit';
      g.pointerEvents = 'none';
      g.mixBlendMode = 'screen';
      // A white highlight is what a glare is on both themes; `screen` blending keeps it subtle.
      g.background = 'radial-gradient(circle at var(--gx, 50%) var(--gy, 50%), rgba(255, 255, 255, 0.22), transparent 55%)';
    }
  }

  onMove(event: PointerEvent): void {
    if (!this.active) {
      return;
    }
    const rect = this.host.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    this.host.classList.add('live');
    this.host.style.transition = 'transform 0.08s linear';
    this.host.style.transform = `perspective(900px) rotateX(${((0.5 - y) * 14).toFixed(2)}deg) rotateY(${((x - 0.5) * 16).toFixed(2)}deg) translateZ(6px)`;
    this.host.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`);
    this.host.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`);
  }

  reset(): void {
    if (!this.active) {
      return;
    }
    this.host.classList.remove('live');
    this.host.style.transition = 'transform 0.6s var(--ease), box-shadow 0.6s';
    this.host.style.transform = '';
  }
}
