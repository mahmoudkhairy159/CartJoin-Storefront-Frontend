import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

import { prefersReducedMotion } from './motion.util';

/**
 * The "flying dot": on add-to-cart a 14px accent dot arcs from the clicked
 * button into the header cart icon (700ms), then the badge bumps. The header
 * registers its cart icon via `registerAnchor()`; any element carrying
 * `data-cart-anchor` is the fallback. `bumpTick` increments when the dot lands
 * so the header can replay its `.bump` animation.
 */
@Injectable({ providedIn: 'root' })
export class CartFxService {
  private readonly document = inject(DOCUMENT);
  private readonly bumpSignal = signal(0);
  private anchor: HTMLElement | null = null;

  readonly bumpTick = this.bumpSignal.asReadonly();

  registerAnchor(element: HTMLElement | null): void {
    this.anchor = element;
  }

  /** Accepts the click `Event` (anything with `clientX`/`clientY`); otherwise just bumps the badge. */
  fly(fromEvent: Event | { clientX: number; clientY: number } | null | undefined): void {
    const target = this.anchor ?? this.document.querySelector<HTMLElement>('[data-cart-anchor]');
    const body = this.document.body;
    const from = toPoint(fromEvent);
    if (!from || !target || !body || prefersReducedMotion() || typeof body.animate !== 'function') {
      this.bump();
      return;
    }
    const dot = this.document.createElement('div');
    dot.className = 'fly';
    dot.setAttribute('aria-hidden', 'true');
    const style = dot.style;
    style.position = 'fixed';
    style.left = '0';
    style.top = '0';
    style.width = '14px';
    style.height = '14px';
    style.borderRadius = '50%';
    style.background = 'var(--accent)';
    style.boxShadow = '0 0 0 4px color-mix(in srgb, var(--accent) 25%, transparent)';
    style.zIndex = '998';
    style.pointerEvents = 'none';
    body.appendChild(dot);

    const to = target.getBoundingClientRect();
    const sx = from.clientX - 7;
    const sy = from.clientY - 7;
    const ex = to.left + to.width / 2 - 7;
    const ey = to.top + to.height / 2 - 7;
    const animation = dot.animate(
      [
        { transform: `translate(${sx}px, ${sy}px) scale(1)` },
        { transform: `translate(${(sx + ex) / 2}px, ${Math.min(sy, to.top) - 120}px) scale(1.4)`, offset: 0.5 },
        { transform: `translate(${ex}px, ${ey}px) scale(0.3)`, opacity: 0.6 },
      ],
      { duration: 700, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'forwards' },
    );
    const finish = (): void => {
      dot.remove();
      this.bump();
    };
    animation.onfinish = finish;
    animation.oncancel = finish;
  }

  bump(): void {
    this.bumpSignal.update((value) => value + 1);
  }
}

function toPoint(event: unknown): { clientX: number; clientY: number } | null {
  if (!event || typeof event !== 'object') {
    return null;
  }
  const candidate = event as { clientX?: unknown; clientY?: unknown };
  return typeof candidate.clientX === 'number' && typeof candidate.clientY === 'number'
    ? { clientX: candidate.clientX, clientY: candidate.clientY }
    : null;
}
