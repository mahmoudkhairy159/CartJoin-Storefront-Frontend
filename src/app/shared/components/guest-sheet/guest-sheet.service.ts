import { Injectable, signal } from '@angular/core';

/** Why the guest is being asked to sign in — picks the sheet's copy. */
export type GuestSheetReason = 'cart' | 'wishlist' | 'account';

/**
 * The "Sign in to …" bottom sheet shown to guests who reach an account-only
 * action (wishlist, questions, review votes). Rendered once by the storefront layout.
 */
@Injectable({ providedIn: 'root' })
export class GuestSheetService {
  private readonly visibleSignal = signal(false);
  private readonly reasonSignal = signal<GuestSheetReason>('cart');
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly visible = this.visibleSignal.asReadonly();
  readonly reason = this.reasonSignal.asReadonly();

  /**
   * Show the sheet for `reason` (picks the copy). It is a modal that holds
   * focus, so by default it stays until the shopper dismisses it (WCAG 2.2.1);
   * pass `autoHideMs` > 0 to dismiss it on a timer.
   */
  show(reason: GuestSheetReason = 'cart', autoHideMs = 0): void {
    this.reasonSignal.set(reason);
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
