import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { I18nService } from '@core/i18n/i18n.service';
import { formatDate } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
  ArrowLeft,
  ArrowRight,
  Lock,
  LucideAngularModule,
  Minus,
  Plus,
  TriangleAlert,
  X,
} from 'lucide-angular';
import { debounceTime, distinctUntilChanged, filter, finalize, map, of, switchMap } from 'rxjs';

import { SessionStore } from '@core/auth/session.store';
import { CartApi } from '@core/api/cart.api';
import { MoneyApi } from '@core/api/money.api';
import { ToastService } from '@core/notifications/toast.service';
import { gradientFor } from '@core/placeholders';
import { CartStore } from '@core/state/cart.store';
import { CheckoutStore } from '../checkout/checkout.store';
import { WishlistStore } from '@core/state/wishlist.store';
import { CartItem, CouponEvaluation } from '@domain/models/commerce.model';
import { addMoney, compareMoney, isZeroMoney, percent, subMoney } from '@domain/money';
import { LoyaltyRedemptionPreview, WalletPreview } from '@domain/models/money-loyalty.model';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { provideLucideIcons } from '@shared/icons';

/**
 * TODO(settings): read the threshold from `storefront/settings` once the
 * backend exposes it; the cart resource may also carry `free_shipping_threshold`.
 */
export const FREE_SHIPPING_THRESHOLD = '1500.00';

/**
 * The basket, grouped by the vendor who ships each line. State lives in
 * `CartStore`; this page only orchestrates the coupon / gift-card / wallet /
 * loyalty mutations and renders the sticky summary.
 */
@Component({
  selector: 'app-cart',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslatePipe,
    MoneyPipe,
    PhotoComponent,
    EmptyStateComponent,
    SkeletonComponent,
    LucideAngularModule,
  ],
  providers: [provideLucideIcons({ ArrowLeft, ArrowRight, Lock, Minus, Plus, TriangleAlert, X })],
  templateUrl: './cart.component.html',
  styleUrl: './cart.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CartComponent implements OnDestroy {
  readonly session = inject(SessionStore);
  private readonly api = inject(CartApi);
  private readonly money = inject(MoneyApi);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly language = inject(I18nService).language;
  private readonly now = signal(Date.now());
  private readonly clock = setInterval(() => this.now.set(Date.now()), 30_000);

  readonly store = inject(CartStore);
  readonly canRetryCheckout = inject(CheckoutStore).canRetry;
  readonly wishlist = inject(WishlistStore);
  readonly gradientFor = gradientFor;

  readonly cart = this.store.cart;
  readonly groups = this.store.vendorGroups;
  readonly loading = computed(() => this.store.loading() && !this.cart());
  readonly isEmpty = computed(() => !this.loading() && this.store.items().length === 0);
  readonly currency = computed(() => this.cart()?.currency ?? 'EGP');
  /** The cart's own currency id — the wallet/loyalty previews are cart-scoped. */
  readonly currencyId = computed(() => this.cart()?.currency_id ?? null);
  readonly threshold = computed(
    () => this.cart()?.free_shipping_threshold || FREE_SHIPPING_THRESHOLD,
  );
  readonly shipProgress = computed(() => percent(this.cart()?.subtotal, this.threshold()));
  readonly freeShipping = computed(
    () => compareMoney(this.cart()?.subtotal, this.threshold()) >= 0,
  );
  readonly remainingForFree = computed(() => subMoney(this.threshold(), this.cart()?.subtotal));
  /** Human, locale-formatted expiry instant — "10080 min" reads like a raw counter. */
  readonly expiresUntil = computed(() => {
    const at = this.cart()?.expires_at;
    if (!at) {
      return null;
    }
    if (new Date(at).getTime() <= this.now()) {
      return null;
    }
    return formatDate(at, 'MMM d, HH:mm', this.language());
  });
  readonly giftCardTotal = computed(() =>
    addMoney(
      ...(this.cart()?.gift_card_applications ?? []).map((application) => application.amount),
    ),
  );
  readonly hasDiscount = computed(() => !isZeroMoney(this.cart()?.discount_total));
  readonly hasTax = computed(() => !isZeroMoney(this.cart()?.tax_total));

  /* ---------- coupon ---------- */
  readonly couponControl: FormControl<string> = this.fb.control('');
  readonly couponBusy = signal(false);
  readonly couponEval = toSignal<CouponEvaluation | null>(
    this.couponControl.valueChanges.pipe(
      map((value) => value.trim()),
      debounceTime(400),
      distinctUntilChanged(),
      switchMap((code) =>
        code.length < 3 ? of(null) : this.api.evaluateCoupon(code).pipe(map((r) => r ?? null)),
      ),
    ),
    { initialValue: null },
  );

  /* ---------- gift card ---------- */
  readonly giftCardControl: FormControl<string> = this.fb.control('');
  readonly giftCardBusy = signal(false);

  /* ---------- wallet & loyalty ---------- */
  readonly walletPreview = signal<WalletPreview | null>(null);
  readonly walletBusy = signal(false);
  readonly walletOn = computed(() => Number(this.cart()?.wallet_applied ?? 0) > 0);
  readonly loyaltyPoints = signal(0);
  readonly loyaltyPreview = signal<LoyaltyRedemptionPreview | null>(null);
  readonly loyaltyBusy = signal(false);
  readonly loyaltyOn = computed(() => (this.cart()?.loyalty_redemption?.points ?? 0) > 0);

  constructor() {
    // Arriving on the page always syncs from the server — SPA sign-in or a
    // mutation on another surface can leave the store a beat stale, and the
    // basket must never need a manual reload to tell the truth.
    this.store.refresh();

    // Both previews are currency-scoped server-side (WalletPreviewRequest /
    // PreviewLoyaltyRedemptionRequest require currency_id). The cart carries
    // its own currency id, so (re)load the previews whenever the cart's
    // currency becomes known or changes.
    let loadedFor: number | null = null;
    effect(() => {
      const currencyId = this.currencyId();
      if (!this.session.isAuthenticated() || !currencyId || currencyId === loadedFor) {
        return;
      }
      loadedFor = currencyId;
      untracked(() => {
        this.api
          .walletPreview(currencyId)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (preview) => this.walletPreview.set(preview ?? null),
            error: () => undefined,
          });

        this.money
          .loyaltyAccount()
          .pipe(
            map((account) => account?.available_points ?? 0),
            switchMap((points) => {
              this.loyaltyPoints.set(points);
              return points > 0 ? this.api.loyaltyPreview(currencyId, points) : of(undefined);
            }),
            takeUntilDestroyed(this.destroyRef),
          )
          .subscribe({
            next: (preview) => this.loyaltyPreview.set(preview ?? null),
            error: () => undefined,
          });
      });
    });
  }

  ngOnDestroy(): void {
    clearInterval(this.clock);
  }

  attrs(item: CartItem): string {
    const values = item.variant.attribute_values?.map((value) => value.value).filter(Boolean) ?? [];
    return values.length ? values.join(' / ') : (item.variant.name ?? '');
  }

  changeQuantity(item: CartItem, delta: number): void {
    const next = item.quantity + delta;
    if (next <= 0) {
      this.store.remove(item);
      return;
    }
    this.store
      .setQuantity(item, next)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => undefined, error: () => undefined });
  }

  remove(item: CartItem): void {
    this.store.remove(item);
  }

  saveForLater(item: CartItem): void {
    if (!this.session.isAuthenticated()) { this.toast.show('guest.benefits'); return; }
    if (!this.wishlist.has(item.variant.id)) {
      this.wishlist.toggle(item.variant.id);
    }
    this.store.remove(item);
  }

  applyCoupon(): void {
    const code = this.couponControl.value.trim();
    if (!code || this.couponBusy()) {
      return;
    }
    this.couponBusy.set(true);
    this.store
      .apply(this.api.applyCoupon(code))
      .pipe(
        finalize(() => this.couponBusy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.couponControl.setValue('');
          this.toast.show('cart.couponApplied', { tone: 'success' });
        },
        error: (error: unknown) =>
          this.toast.show(serverMessage(error) ?? 'cart.couponRejected', {
            translate: !serverMessage(error),
            tone: 'danger',
          }),
      });
  }

  removeCoupon(): void {
    this.store
      .apply(this.api.removeCoupon())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => this.toast.show('cart.couponRemoved'), error: () => undefined });
  }

  applyGiftCard(): void {
    const code = this.giftCardControl.value.trim();
    if (!code || this.giftCardBusy()) {
      return;
    }
    this.giftCardBusy.set(true);
    this.store
      .apply(this.api.applyGiftCard(code))
      .pipe(
        finalize(() => this.giftCardBusy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.giftCardControl.setValue('');
          this.toast.show('cart.giftCardApplied', { tone: 'success' });
        },
        error: (error: unknown) =>
          this.toast.show(serverMessage(error) ?? 'cart.giftCardRejected', {
            translate: !serverMessage(error),
            tone: 'danger',
          }),
      });
  }

  removeGiftCard(applicationId: number): void {
    this.store
      .apply(this.api.removeGiftCard(applicationId))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => undefined, error: () => undefined });
  }

  toggleWallet(): void {
    if (this.walletBusy()) {
      return;
    }
    this.walletBusy.set(true);
    const mutation = this.walletOn()
      ? this.api.removeWallet()
      : this.api.applyWallet(
          this.walletPreview()!.currency_id,
          this.walletPreview()!.policy_checksum,
        );
    this.store
      .apply(mutation)
      .pipe(
        finalize(() => this.walletBusy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: () => undefined, error: () => undefined });
  }

  toggleLoyalty(): void {
    if (
      this.loyaltyBusy() ||
      (!this.loyaltyOn() && (this.loyaltyPoints() <= 0 || !this.loyaltyPreview()))
    ) {
      return;
    }
    this.loyaltyBusy.set(true);
    const mutation = this.loyaltyOn()
      ? this.api.removeLoyalty()
      : this.api.applyLoyalty(this.loyaltyPoints(), this.loyaltyPreview()!.policy_checksum);
    this.store
      .apply(mutation)
      .pipe(
        finalize(() => this.loyaltyBusy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: () => undefined, error: () => undefined });
  }

  couponHint(): { ok: boolean; text: string; translate: boolean } | null {
    const evaluation = this.couponEval();
    if (!evaluation || !this.couponControl.value.trim()) {
      return null;
    }
    if (evaluation.eligible) {
      return { ok: true, text: 'cart.couponEligible', translate: true };
    }
    return {
      ok: false,
      text: evaluation.message || 'cart.couponIneligible',
      translate: !evaluation.message,
    };
  }
}

function serverMessage(error: unknown): string | null {
  return (error as { error?: { message?: string } } | null)?.error?.message ?? null;
}
