import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable, finalize } from 'rxjs';

import { CartApi } from '@core/api/cart.api';
import { ToastService } from '@core/notifications/toast.service';
import { CartStore } from '@core/state/cart.store';
import { Cart } from '@domain/models/commerce.model';

interface CouponMessage {
  text: string;
  translate: boolean;
}

const COUPON_REASONS = new Set([
  'not_found',
  'inactive',
  'not_started',
  'expired',
  'usage_limit_reached',
  'per_user_limit_reached',
  'below_minimum_order',
  'product_not_eligible',
  'first_order_only',
  'not_stackable',
  'zero_discount',
  'currency_mismatch',
]);

function couponMessage(reason?: unknown, message?: unknown): CouponMessage {
  if (typeof message === 'string' && message) {
    return { text: message, translate: false };
  }
  if (typeof reason === 'string' && COUPON_REASONS.has(reason)) {
    return { text: `cart.couponReasons.${reason}`, translate: true };
  }
  return { text: 'cart.couponRejected', translate: true };
}

@Component({
  selector: 'app-coupon-editor',
  imports: [ReactiveFormsModule, TranslatePipe],
  templateUrl: './coupon-editor.component.html',
  styleUrl: './coupon-editor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CouponEditorComponent {
  private readonly api = inject(CartApi);
  private readonly cart = inject(CartStore);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly inputId = input.required<string>();
  readonly disabled = input(false);
  readonly shippingQuoted = input(false);
  readonly quoteReason = input<string | null>(null);
  readonly quoteMessage = input<string | null>(null);
  readonly changed = output<void>();
  readonly code = new FormControl('', { nonNullable: true });
  readonly busy = signal(false);
  readonly error = signal<CouponMessage | null>(null);
  readonly basket = this.cart.cart;
  readonly pendingShipping = computed(() => this.basket()?.coupon_pending_shipping ?? false);
  readonly attachedError = computed(() => {
    const basket = this.basket();
    const reason = this.shippingQuoted() ? this.quoteReason() : basket?.coupon_reason_code;
    const message = this.shippingQuoted() ? this.quoteMessage() : basket?.coupon_message;
    return reason ? couponMessage(reason, message) : null;
  });
  readonly editing = signal(false);

  edit(): void {
    this.error.set(null);
    this.editing.set(true);
  }

  apply(): void {
    const code = this.code.value.trim();
    if (code) {
      this.mutate(this.api.applyCoupon(code), 'cart.couponApplied');
    }
  }

  remove(): void {
    this.mutate(this.api.removeCoupon(), 'cart.couponRemoved');
  }

  private mutate(request: Observable<Cart | undefined>, success: string): void {
    if (this.disabled() || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.cart.apply(request)
      .pipe(
        finalize(() => this.busy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (basket) => {
          if (!basket) return;
          this.code.reset();
          this.editing.set(false);
          this.toast.show(basket.coupon_pending_shipping ? 'cart.couponSaved' : success, { tone: 'success' });
          this.changed.emit();
        },
        error: (error: unknown) => {
          const failure = error instanceof HttpErrorResponse ? error.error : null;
          this.error.set(couponMessage(failure?.errors?.reason_code, failure?.message));
        },
      });
  }
}
