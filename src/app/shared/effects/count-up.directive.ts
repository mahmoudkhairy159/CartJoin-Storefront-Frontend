import { DestroyRef, Directive, ElementRef, effect, inject, input, numberAttribute } from '@angular/core';

import { easeOutCubic, prefersReducedMotion } from './motion.util';

/**
 * `[appCountUp]="value"` — counts the host's text from 0 to `value` over 1.4s
 * (cubic ease-out), formatted with `toLocaleString('en-EG')` and `decimals`
 * fraction digits. Display-only: KPIs, loyalty points, wallet balances.
 * Non-numeric input is written verbatim. Reduced motion writes the final value.
 */
@Directive({ selector: '[appCountUp]' })
export class CountUpDirective {
  readonly appCountUp = input.required<number | string>();
  readonly decimals = input(0, { transform: numberAttribute });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private frame = 0;

  constructor() {
    effect(() => {
      const raw = this.appCountUp();
      const decimals = this.decimals();
      const target = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, ''));
      cancelAnimationFrame(this.frame);
      if (!Number.isFinite(target)) {
        this.host.textContent = String(raw);
        return;
      }
      if (prefersReducedMotion()) {
        this.host.textContent = this.format(target, decimals);
        return;
      }
      const start = performance.now();
      const step = (now: number): void => {
        const k = Math.min(1, (now - start) / 1400);
        this.host.textContent = this.format(target * easeOutCubic(k), decimals);
        if (k < 1) {
          this.frame = requestAnimationFrame(step);
        }
      };
      this.frame = requestAnimationFrame(step);
    });
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.frame));
  }

  private format(value: number, decimals: number): string {
    return value.toLocaleString('en-EG', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }
}
