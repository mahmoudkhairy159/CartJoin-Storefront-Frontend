import { Directive, ElementRef, effect, inject, input } from '@angular/core';

/** Replay successful cart feedback, including when the same variant is added again. */
@Directive({ selector: '[appCartBump]' })
export class CartBumpDirective {
  readonly appCartBump = input(0);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    effect((onCleanup) => {
      const version = this.appCartBump();
      if (!version || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return;
      }
      const animation = this.element.animate(
        [
          { transform: 'scale(1)' },
          { transform: 'translateY(-4px) scale(1.16)', offset: 0.35 },
          { transform: 'translateY(1px) scale(0.96)', offset: 0.7 },
          { transform: 'scale(1)' },
        ],
        { duration: 460, easing: 'ease-out' },
      );
      onCleanup(() => animation.cancel());
    });
  }
}
