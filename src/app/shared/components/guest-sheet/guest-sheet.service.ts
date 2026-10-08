import { Injectable, signal } from '@angular/core';

/**
 * The "Sign in to keep this basket" bottom sheet shown to guests who try to
 * add to cart / wishlist. Rendered once by the storefront layout.
 */
@Injectable({ providedIn: 'root' })
export class GuestSheetService {
  private readonly visibleSignal = signal(false);
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly visible = this.visibleSignal.asReadonly();

  /** Show the sheet; `autoHideMs` (default 11s) dismisses it on its own. */
  show(autoHideMs = 11_000): void {
    this.visibleSignal.set(true);
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = autoHideMs > 0 ? setTimeout(() => this.hide(), autoHideMs) : null;
  }

  hide(): void {
    this.visibleSignal.set(false);
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
