import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { I18nService } from '@core/i18n/i18n.service';
import { formatDate } from '@angular/common';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { filter, finalize, take } from 'rxjs';

import { SessionStore } from '@core/auth/session.store';
import { CartApi } from '@core/api/cart.api';
import { MoneyApi } from '@core/api/money.api';
import { ToastService } from '@core/notifications/toast.service';
import { CartStore } from '@core/state/cart.store';
import { CheckoutStore } from '../checkout/checkout.store';
import { CartLineActionsComponent } from './cart-line-actions.component';
import { cartVariantLabel } from '../commerce-common/product-adapters';
import { addMoney, compareMoney, isZeroMoney, maxMoney, percent, subMoney } from '@domain/money';
import { LoyaltyRedemptionPreview, WalletPreview } from '@domain/models/money-loyalty.model';
import { EmptyStateComponent, PhotoComponent, SkeletonComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { CouponEditorComponent } from '../commerce-common/coupon-editor/coupon-editor.component';
import { giftCardAmountValidators, toDecimalString } from '../commerce-common/gift-card-amount';
import { IconComponent } from '@shared/icons';

/**
 * The basket, grouped by the vendor who ships each line. State lives in
 * `CartStore`; this page only orchestrates the coupon / gift-card / wallet /
 * loyalty mutations and renders the sticky summary.
 */
@Component({
  selector: 'app-cart',
  host: { tabindex: '-1', role: 'region', 'aria-labelledby': 'basket-label' },
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslatePipe,
    MoneyPipe,
    PhotoComponent,
    EmptyStateComponent,
    SkeletonComponent,
    CouponEditorComponent,
    CartLineActionsComponent,
    IconComponent,
  ],
  templateUrl: './cart.component.html',
  styleUrl: './cart.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CartComponent implements OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly productLinks = viewChildren<ElementRef<HTMLAnchorElement>>('productLink');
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
  readonly checkoutStore = inject(CheckoutStore);
  readonly canRetryCheckout = this.checkoutStore.canRetry;
  readonly resumedInvoiceId = this.checkoutStore.resumedInvoiceId;

  readonly cart = this.store.cart;
  readonly groups = this.store.vendorGroups;
  readonly loading = computed(() => this.store.loading() && !this.cart());
  readonly isEmpty = computed(() => !this.loading() && this.store.items().length === 0);
  readonly currency = computed(() => this.cart()?.currency);
  /** The cart's own currency id — the wallet/loyalty previews are cart-scoped. */
  readonly currencyId = computed(() => this.cart()?.currency_id ?? null);
  readonly threshold = computed(() => {
    const amount = this.cart()?.free_shipping_threshold;
    return typeof amount === 'string' && /^\d{1,10}(?:\.\d{1,2})?$/.test(amount) && !isZeroMoney(amount)
      ? amount
      : null;
  });
  readonly shipProgress = computed(() => percent(this.cart()?.subtotal, this.threshold()));
  readonly freeShipping = computed(() => {
    const threshold = this.threshold();
    return threshold !== null && compareMoney(this.cart()?.subtotal, threshold) >= 0;
  });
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
  readonly giftCardTotal = computed(
    () =>
      this.cart()?.gift_card_total ??
      addMoney(
        ...(this.cart()?.gift_card_applications ?? []).map((application) => application.amount),
      ),
  );
  readonly hasTax = computed(() => !isZeroMoney(this.cart()?.tax_total));
  readonly isZeroMoney = isZeroMoney;
  readonly otherDiscount = computed(() =>
    maxMoney('0.00', subMoney(this.cart()?.discount_total, this.cart()?.coupon_discount)),
  );

  /* ---------- gift card ---------- */
  readonly giftCardControl: FormControl<string> = this.fb.control('');
  readonly giftCardAmountControl: FormControl<string> = this.fb.control('', {
    validators: [giftCardAmountValidators(() => this.giftCardRemaining())],
  });
  readonly giftCardBusy = signal(false);
  /** Payable amount a new gift card can still cover (gross minus applied tenders). */
  readonly giftCardRemaining = computed(() =>
    maxMoney(
      '0.00',
      subMoney(
        this.cart()?.grand_total,
        addMoney(
          this.cart()?.wallet_tender_total ?? this.cart()?.wallet_applied,
          this.cart()?.loyalty_discount_total ?? this.cart()?.loyalty_redemption?.value,
          this.giftCardTotal(),
        ),
      ),
    ),
  );

  /* ---------- wallet & loyalty ---------- */
  private walletIntent: { signature: string; key: string } | null = null;
  private loyaltyIntent: { signature: string; key: string } | null = null;
  readonly increment = (value: number) => value + 1;
  readonly previewRefresh = signal(0);
  readonly previewFailed = signal(false);
  readonly walletPreview = signal<WalletPreview | null>(null);
  readonly walletBusy = signal(false);
  readonly walletOn = computed(() => Number(this.cart()?.wallet_applied ?? 0) > 0);
  readonly loyaltyPoints = signal(0);
  readonly loyaltyAvailable = signal(0);
  readonly loyaltyIncrement = signal(1);
  readonly loyaltyError = signal(false);
  readonly loyaltyPreview = signal<LoyaltyRedemptionPreview | null>(null);
  readonly loyaltyBusy = signal(false);
  readonly loyaltyOn = computed(() => (this.cart()?.loyalty_redemption?.points ?? 0) > 0);

  constructor() {
    // The conditional layout outlet can mount after NavigationEnd. In either
    // timing, reuse CartStore's initial read and resync on subsequent visits.
    const router = inject(Router);
    const navigation = router.currentNavigation() ?? router.lastSuccessfulNavigation();
    if (navigation?.previousNavigation) {
      this.store.refresh();
    } else if (!this.cart()) {
      toObservable(this.store.loading)
        .pipe(
          filter((loading) => !loading),
          take(1),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe(() => {
          if (!this.cart()) this.store.refresh();
        });
    }

    // The gift-card amount defaults to the remaining payable and follows it
    // until the shopper edits the field themselves; once edited, the change
    // still re-runs validation against the new ceiling.
    effect(() => {
      const remaining = this.giftCardRemaining();
      if (this.giftCardAmountControl.pristine) {
        this.giftCardAmountControl.setValue(remaining);
      } else {
        this.giftCardAmountControl.updateValueAndValidity();
      }
    });

    // Both previews are currency-scoped server-side (WalletPreviewRequest /
    // PreviewLoyaltyRedemptionRequest require currency_id). The cart carries
    // its own currency id, so (re)load the previews whenever the cart's
    // currency becomes known or changes.
    effect((cleanup) => {
      this.previewRefresh();
      const cart = this.cart();
      this.walletPreview.set(null);
      this.previewFailed.set(false);
      if (this.store.loading() || !this.session.isAuthenticated() || !cart?.currency_id) return;
      const sub = this.api.walletPreview(cart.currency_id).subscribe({
        next: preview => this.walletPreview.set(preview ?? null),
        error: () => this.previewFailed.set(true),
      });
      cleanup(() => sub.unsubscribe());
    });
    effect((cleanup) => {
      const currencyId = this.currencyId();
      const hasHold = this.loyaltyOn();
      if (!this.session.isAuthenticated() || !currencyId || hasHold) return;

      const sub = this.money.loyaltyAccount().subscribe({
        next: (account) => {
          const available = account?.available_points ?? 0;
          const increment = Math.max(1, account?.redemption_increment ?? 1);
          this.loyaltyAvailable.set(available);
          this.loyaltyIncrement.set(increment);
          this.loyaltyPoints.set(available - (available % increment));
        },
        error: () => this.loyaltyAvailable.set(0),
      });
      cleanup(() => sub.unsubscribe());
    });
    effect((cleanup) => {
      const cart = this.cart();
      const currencyId = this.currencyId();
      const points = this.loyaltyPoints();
      this.loyaltyPreview.set(null);
      this.loyaltyError.set(false);
      if (
        this.store.loading() ||
        !this.session.isAuthenticated() ||
        !cart ||
        !currencyId ||
        this.loyaltyOn() ||
        points <= 0
      )
        return;

      const sub = this.api.loyaltyPreview(currencyId, points).subscribe({
        next: (preview) => this.loyaltyPreview.set(preview ?? null),
        error: () => this.loyaltyError.set(true),
      });
      cleanup(() => sub.unsubscribe());
    });
  }

  ngOnDestroy(): void {
    clearInterval(this.clock);
  }

  focusNeighbour(link: HTMLAnchorElement): void {
    const links = this.productLinks();
    const index = links.findIndex((entry) => entry.nativeElement === link);
    const neighbour = links[index + 1] ?? links[index - 1];
    // The region survives both an empty basket and a failed optimistic removal.
    (neighbour?.nativeElement ?? this.host.nativeElement).focus();
  }

  readonly attrs = cartVariantLabel;

  applyGiftCard(): void {
    const code = this.giftCardControl.value.trim();
    const amount = this.giftCardAmountControl.value.trim();
    if (!code || this.giftCardBusy() || this.giftCardAmountControl.invalid) {
      if (code) {
        this.giftCardAmountControl.markAsTouched();
      }
      return;
    }
    this.giftCardBusy.set(true);
    this.store
      .apply(this.api.applyGiftCard(code, toDecimalString(amount)))
      .pipe(
        finalize(() => this.giftCardBusy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.giftCardControl.setValue('');
          this.resetGiftCardAmount();
          this.toast.show('cart.giftCardApplied', { tone: 'success' });
        },
        error: (error: unknown) =>
          this.toast.show(serverMessage(error) ?? 'cart.giftCardRejected', {
            translate: !serverMessage(error),
            tone: 'danger',
          }),
      });
  }

  /** Keep the suggested amount pinned to the server's remaining payable until the shopper edits it. */
  resetGiftCardAmount(): void {
    this.giftCardAmountControl.setValue(this.giftCardRemaining(), { emitEvent: true });
    this.giftCardAmountControl.markAsPristine();
    this.giftCardAmountControl.markAsUntouched();
  }

  removeGiftCard(applicationId: number): void {
    if (this.giftCardBusy()) return;
    this.giftCardBusy.set(true);
    this.store
      .apply(this.api.removeGiftCard(applicationId))
      .pipe(
        finalize(() => this.giftCardBusy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        error: (error: unknown) => {
          const message = serverMessage(error);
          this.toast.show(message ?? 'cart.giftCardRejected', {
            translate: !message,
            tone: 'danger',
          });
        },
      });
  }

  toggleWallet(): void {
    if (this.walletBusy()) {
      return;
    }
    const preview = this.walletPreview();
    const hold = this.cart()?.wallet_hold_public_id;
    const removing = this.walletOn();
    if ((removing && !hold) || (!removing && !preview?.eligible)) {
      this.store.refresh();
      return;
    }
    const signature = JSON.stringify([this.cart()?.id, removing ? hold : [preview?.quote_revision, preview?.currency_id, preview?.policy_checksum], removing]);
    if (signature !== this.walletIntent?.signature) this.walletIntent = { signature, key: crypto.randomUUID() };
    this.walletBusy.set(true);
    const mutation = removing
      ? this.api.removeWallet(hold!, this.walletIntent.key)
      : this.api.applyWallet(preview!, this.walletIntent.key);
    this.store
      .apply(mutation)
      .pipe(
        finalize(() => this.walletBusy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => { this.walletIntent = null; },
        error: (error: unknown) => {
          this.toast.show(serverMessage(error) ?? 'errors.generic', { translate: !serverMessage(error), tone: 'danger' });
          this.store.refresh();
        },
      });
  }

  toggleLoyalty(): void {
    if (
      this.loyaltyBusy() ||
      (!this.loyaltyOn() && (this.loyaltyPoints() <= 0 || !this.loyaltyPreview()))
    ) {
      return;
    }
    this.loyaltyBusy.set(true);
    const removing = this.loyaltyOn();
    const mutation = removing ? this.api.removeLoyalty() : this.applyLoyaltyWithStableKey();
    this.store
      .apply(mutation)
      .pipe(
        finalize(() => this.loyaltyBusy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          if (!removing) this.loyaltyIntent = null;
        },
        error: () => this.loyaltyError.set(true),
      });
  }

  /**
   * One redemption attempt = one key. `crypto.randomUUID()` is minted when the
   * attempt starts and reused across retries of the same (cart, points,
   * checksum) intent; it resets after success or whenever the input changes.
   */
  private applyLoyaltyWithStableKey() {
    const signature = JSON.stringify([
      this.cart()?.id,
      this.loyaltyPoints(),
      this.loyaltyPreview()?.policy_checksum,
    ]);
    if (this.loyaltyIntent?.signature !== signature) {
      this.loyaltyIntent = { signature, key: crypto.randomUUID() };
    }
    return this.api.applyLoyalty(
      this.loyaltyPoints(),
      this.loyaltyPreview()!.policy_checksum,
      this.loyaltyIntent.key,
    );
  }
}

function serverMessage(error: unknown): string | null {
  return (error as { error?: { message?: string } } | null)?.error?.message ?? null;
}
