import { DOCUMENT } from '@angular/common';
import { Directive, Injectable, OnDestroy, inject, input, signal } from '@angular/core';

import { hasFinePointer } from './motion.util';

export interface PeekState {
  image: string | null;
  gradient: string | null;
  /** Optional numeral / letter shown over the gradient while the photo loads. */
  label: string;
}

/**
 * State for the single hover-follow preview (`#peek`) that the storefront
 * layout renders. `[appPeek]` on list rows (category index, maisons) shows a
 * 250px photo card that trails the cursor (+40px, −20px), as in the prototype.
 */
@Injectable({ providedIn: 'root' })
export class PeekService {
  private readonly document = inject(DOCUMENT);
  private readonly visibleSignal = signal(false);
  private readonly imageSignal = signal<string | null>(null);
  private readonly gradientSignal = signal<string | null>(null);
  private readonly labelSignal = signal('');
  private readonly xSignal = signal(0);
  private readonly ySignal = signal(0);

  readonly visible = this.visibleSignal.asReadonly();
  readonly image = this.imageSignal.asReadonly();
  readonly gradient = this.gradientSignal.asReadonly();
  readonly label = this.labelSignal.asReadonly();
  /** Viewport coordinates of the preview's centre. */
  readonly x = this.xSignal.asReadonly();
  readonly y = this.ySignal.asReadonly();

  private readonly onMove = (event: PointerEvent): void => {
    this.xSignal.set(event.clientX + 40);
    this.ySignal.set(event.clientY - 20);
  };

  show(state: Partial<PeekState>, origin?: { x: number; y: number }): void {
    if (!hasFinePointer()) {
      return;
    }
    this.imageSignal.set(state.image ?? null);
    this.gradientSignal.set(state.gradient ?? null);
    this.labelSignal.set(state.label ?? '');
    if (origin) {
      this.xSignal.set(origin.x + 40);
      this.ySignal.set(origin.y - 20);
    }
    if (!this.visibleSignal()) {
      this.document.addEventListener('pointermove', this.onMove, { passive: true });
    }
    this.visibleSignal.set(true);
  }

  hide(): void {
    if (!this.visibleSignal()) {
      return;
    }
    this.visibleSignal.set(false);
    this.document.removeEventListener('pointermove', this.onMove);
  }
}

/**
 * `[appPeek]` — shows the hover-follow preview while the pointer is over the
 * host. `peekImage` is a URL, `peekGradient` a CSS gradient fallback,
 * `peekLabel` an optional glyph drawn over the gradient.
 */
@Directive({
  selector: '[appPeek]',
  host: {
    '(pointerenter)': 'enter($event)',
    '(pointerleave)': 'leave()',
    '(pointercancel)': 'leave()',
  },
})
export class PeekDirective implements OnDestroy {
  readonly peekImage = input<string | null | undefined>(null);
  readonly peekGradient = input<string | null | undefined>(null);
  readonly peekLabel = input('');

  private readonly peek = inject(PeekService);

  enter(event: PointerEvent): void {
    this.peek.show(
      { image: this.peekImage() ?? null, gradient: this.peekGradient() ?? null, label: this.peekLabel() },
      { x: event.clientX, y: event.clientY },
    );
  }

  leave(): void {
    this.peek.hide();
  }

  ngOnDestroy(): void {
    this.peek.hide();
  }
}
