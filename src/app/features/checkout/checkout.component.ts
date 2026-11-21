import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { CartApi, WalletShippingContext } from '@core/api/cart.api';
import { WalletPreview } from '@domain/models/money-loyalty.model';
import { finalize } from 'rxjs';
import { placedInvoiceId } from '@core/api/checkout.api';
import { AccountApi } from '@core/api/account.api';
import { SessionStore } from '@core/auth/session.store';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { ToastService } from '@core/notifications/toast.service';
import { PreferencesStore } from '@core/preferences/preferences.store';
import { CartStore } from '@core/state/cart.store';
import { isPurchaseAvailabilityDenial } from '@core/state/purchase-availability.store';
import { CartItem, PaymentProvider } from '@domain/models/commerce.model';
import { CustomerAddress } from '@domain/models/customer.model';
import { isZeroMoney, maxMoney, subMoney } from '@domain/money';
import { PhotoComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import {
  AddressFormComponent,
  createAddressForm,
} from '../commerce-common/address-form/address-form.component';
import { touchAll } from '../commerce-common/form.utils';
import { CouponEditorComponent } from '../commerce-common/coupon-editor/coupon-editor.component';
import { CheckoutStep, CheckoutStore, addressLine } from './checkout.store';
import { IconComponent } from '@shared/icons';

/**
 * Accordion checkout (Baymard): four `.co-sec` blocks — completed steps
 * collapse into a one-line summary with an Edit link, the active one expands,
 * the rest dim. Sticky summary on the side shows the per-vendor split.
 */
@Component({
  selector: 'app-checkout',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    TranslatePipe,
    MoneyPipe,
    PhotoComponent,
    AddressFormComponent,
    CouponEditorComponent,
    IconComponent,
  ],
  templateUrl: './checkout.component.html',
  styleUrl: './checkout.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CheckoutComponent {
  readonly session = inject(SessionStore);
  private readonly storefront = inject(StorefrontSettingsStore);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly accountApi = inject(AccountApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly preferences = inject(PreferencesStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly addressForm = viewChild(AddressFormComponent);
  private readonly couponEditor = viewChild(CouponEditorComponent);

  readonly store = inject(CheckoutStore);
  readonly cart = inject(CartStore);
  private readonly cartApi = inject(CartApi);
  readonly walletQuote = signal<WalletPreview | null>(null);
  readonly walletError = signal(false);
  readonly walletBusy = signal(false);
  private readonly walletRefresh = signal(0);
  private walletIntent?: { signature: string; key: string };
  private readonly walletShipping = computed<WalletShippingContext | undefined>(() => {
    const address = this.store.shippingAddress();
    const method = this.store.selectedShippingId();
    if (!address?.country || !method) return undefined;
    return {
      shipping_method_id: method,
      shipping_address: {
        country: address.country,
        state: address.state,
        city: address.city,
        postal_code: address.postal_code,
      },
    };
  });
  readonly addressLine = addressLine;
  readonly steps: { n: CheckoutStep; key: string }[] = [
    { n: 1, key: 'checkout.address' },
    { n: 2, key: 'checkout.delivery' },
    { n: 3, key: 'checkout.payment' },
    { n: 4, key: 'checkout.review' },
  ];

  private readonly applePayDevice = signal(false);
  readonly applePayAvailable = computed(() => this.applePayDevice() && this.session.isAuthenticated() && this.store.requiresExternalPayment() &&
    this.store.paymentMethods().some(method => method.provider === 'paymob' && method.hosted_methods?.includes('Apple Pay')));
  readonly newAddressForm = createAddressForm(this.fb);
  readonly contactEmail = new FormControl('', {
    nonNullable: true,
    validators: [Validators.email],
  });
  readonly showNewAddress = signal(false);
  readonly saveNewAddress = signal(true);
  readonly savingAddress = signal(false);
  readonly currency = computed(() => this.cart.cart()?.currency);
  readonly walletApplied = computed(() =>
    this.store.quote()?.wallet_tender_total ?? this.cart.cart()?.wallet_applied ?? null,
  );
  readonly hasWallet = computed(() => !isZeroMoney(this.walletApplied()));
  readonly isZeroMoney = isZeroMoney;
  readonly couponBusy = computed(() => this.couponEditor()?.busy() ?? false);
  readonly couponDiscount = computed(
    () => this.store.quote()?.coupon_discount ?? this.cart.cart()?.coupon_discount,
  );
  readonly shippingDiscount = computed(
    () =>
      this.store.quote()?.coupon_shipping_discount ?? this.cart.cart()?.coupon_shipping_discount,
  );
  readonly otherDiscount = computed(() =>
    maxMoney(
      '0.00',
      subMoney(
        this.store.quote()?.discount_total ?? this.cart.cart()?.discount_total,
        this.couponDiscount(),
      ),
    ),
  );
  readonly appliedSummary = computed(() => {
    const basket = this.cart.cart();
    const parts: string[] = [];
    if (basket?.coupon_code) {
      parts.push(basket.coupon_code);
    }
    return parts;
  });

  constructor() {
    effect((onCleanup) => {
      this.walletRefresh();
      const cart = this.cart.cart();
      const shipping = this.walletShipping();
      this.walletQuote.set(null);
      this.walletError.set(false);
      if (
        !this.session.isAuthenticated() ||
        !cart?.currency_id ||
        !shipping ||
        this.store.step() !== 3
      )
        return;
      const sub = this.cartApi.walletPreview(cart.currency_id, shipping).subscribe({
        next: (quote) => this.walletQuote.set(quote ?? null),
        error: () => this.walletError.set(true),
      });
      onCleanup(() => sub.unsubscribe());
    });
    effect(() => {
      if (
        !this.session.isAuthenticated() &&
        this.storefront.settings()?.guest_checkout_enabled === false
      ) {
        void this.router.navigate(['/auth/sign-in'], { queryParams: { returnUrl: '/checkout' } });
      }
    });
    if (!this.session.isAuthenticated()) {
      this.showNewAddress.set(true);
      this.saveNewAddress.set(false);
    }
    this.store.loadAddresses();
    this.store.loadPaymentMethods();
    effect(() => {
      this.preferences.language();
      untracked(() => {
        if (this.store.step() >= 2 && !this.store.submitting() && !this.store.canRetry()) {
          this.store.refreshShipping();
        }
      });
    });
    afterNextRender(() => {
      const device = (window as Window & { ApplePaySession?: { canMakePayments(): boolean } })
        .ApplePaySession;
      this.applePayDevice.set(window.isSecureContext && !!device?.canMakePayments());
      if (this.cart.cart() && this.cart.items().length === 0 && !this.store.canRetry()) {
        void this.router.navigate(['/cart']);
      }
    });
  }

  stateOf(step: CheckoutStep): 'done' | 'active' | 'next' {
    const current = this.store.step();
    return current === step ? 'active' : current > step ? 'done' : 'next';
  }

  refreshWallet(): void {
    this.walletRefresh.update((value) => value + 1);
  }

  changeWallet(remove: boolean): void {
    const cart = this.cart.cart();
    const shipping = this.walletShipping();
    const quote = this.walletQuote();
    if (!cart || !shipping || this.walletBusy() || this.store.submitting() || this.store.canRetry())
      return;
    if (remove ? !cart.wallet_hold_public_id : !quote?.eligible) return;
    const signature = JSON.stringify([
      cart.id,
      remove,
      cart.wallet_hold_public_id,
      remove ? null : [shipping, quote?.quote_revision, quote?.policy_checksum],
    ]);
    if (this.walletIntent?.signature !== signature)
      this.walletIntent = { signature, key: crypto.randomUUID() };
    const request = remove
      ? this.cartApi.removeWallet(cart.wallet_hold_public_id!, this.walletIntent.key)
      : this.cartApi.applyWallet(quote!, this.walletIntent.key, shipping);
    this.walletBusy.set(true);
    this.cart
      .apply(request)
      .pipe(
        finalize(() => this.walletBusy.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.walletIntent = undefined;
          this.store.refreshShipping();
        },
        error: (error) => {
          this.toast.show(error.error?.message || 'checkout.quoteChanged', {
            translate: !error.error?.message,
            tone: 'danger',
          });
          this.cart.refresh();
          this.refreshWallet();
        },
      });
  }

  pickAddress(address: CustomerAddress): void {
    this.store.selectAddress(address.id);
    this.showNewAddress.set(false);
  }

  toggleNewAddress(): void {
    this.showNewAddress.update((open) => !open);
  }

  deliverHere(): void {
    if (this.contactEmail.invalid) {
      this.contactEmail.markAsTouched();
      return;
    }
    this.store.contactEmail.set(this.contactEmail.value);
    if (this.showNewAddress()) {
      const form = this.addressForm();
      if (!form || this.newAddressForm.invalid) {
        touchAll(this.newAddressForm);
        return;
      }
      const checkoutAddress = form.toCheckoutAddress();
      if (this.saveNewAddress()) {
        this.savingAddress.set(true);
        this.accountApi
          .createAddress(form.toPayload())
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (saved) => {
              this.savingAddress.set(false);
              if (saved) {
                this.store.addSavedAddress(saved);
              } else {
                this.store.useNewAddress(checkoutAddress);
              }
              this.showNewAddress.set(false);
              this.advanceFromAddress();
            },
            error: (error: unknown) => {
              this.savingAddress.set(false);
              if (
                mapLaravelErrorsToForm(error, this.newAddressForm).length === 0 &&
                !hasFieldErrors(error)
              ) {
                // Not a validation problem: still let the customer check out with the typed address.
                this.store.useNewAddress(checkoutAddress);
                this.advanceFromAddress();
              }
            },
          });
        return;
      }
      this.store.useNewAddress(checkoutAddress);
      this.advanceFromAddress();
      return;
    }
    if (!this.store.selectedAddress()) {
      this.toast.show('checkout.pickAddress', { tone: 'danger' });
      return;
    }
    this.advanceFromAddress();
  }

  private advanceFromAddress(): void {
    this.store.completeAddress();
    this.scrollTo(2);
  }

  pickShipping(id: number): void {
    this.store.selectedShippingId.set(id);
  }

  pickDay(iso: string): void {
    this.store.preferredDay.set(iso);
  }

  continueToPayment(): void {
    if (this.store.selectedShippingId() === null) {
      this.toast.show('checkout.pickShipping', { tone: 'danger' });
      return;
    }
    this.store.expressApplePay.set(false);
    this.store.goTo(3);
    this.scrollTo(3);
  }

  reviewWithApplePay(): void {
    if (!this.applePayAvailable() || this.store.selectedShippingId() === null || !this.store.requiresExternalPayment()) return;
    this.store.selectedPayment.set('paymob');
    this.store.expressApplePay.set(true);
    this.reviewOrder();
  }

  pickPayment(provider: PaymentProvider): void {
    this.store.expressApplePay.set(false);
    this.store.selectedPayment.set(provider);
  }

  reviewOrder(): void {
    if (this.store.requiresExternalPayment() && !this.store.selectedPayment()) {
      this.toast.show('checkout.pickPayment', { tone: 'danger' });
      return;
    }
    this.store.goTo(4);
    this.scrollTo(4);
  }

  edit(step: CheckoutStep): void {
    this.store.goTo(step);
    this.scrollTo(step);
  }

  placeOrder(): void {
    const retry = this.store.canRetry();
    if (this.walletBusy() || this.store.submitting() || (this.store.purchasesPaused() && !retry)) {
      return;
    }
    if (!retry && this.store.requiresExternalPayment() && !this.store.selectedPayment()) {
      this.edit(3);
      this.toast.show('checkout.pickPayment', { tone: 'danger' });
      return;
    }
    if (!retry && !this.store.agreed()) {
      this.toast.show('checkout.mustAgree', { tone: 'danger' });
      return;
    }
    if (
      !retry &&
      (this.couponBusy() ||
        this.store.shippingLoading() ||
        !this.store.selectedShipping() ||
        this.store.quote()?.coupon_reason_code)
    ) {
      return;
    }
    this.store
      .submit()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (!result) {
            return;
          }
          const invoiceId = result.invoice?.id;
          this.store.reset();
          void this.router.navigate(['/checkout/confirm', invoiceId ?? 'latest']);
        },
        error: (error: unknown) => {
          const placedInvoice = placedInvoiceId(error);
          if (placedInvoice !== null) {
            this.store.reset();
            this.cart.clear();
            void this.router.navigate(['/checkout/confirm', placedInvoice]);
            return;
          }
          if (isPurchaseAvailabilityDenial(error)) {
            this.store.submitError.set('checkout.purchasesPaused');
            return;
          }
          const message = (error as { error?: { message?: string } } | null)?.error?.message;
          const status = (error as { status?: number } | null)?.status;
          const fields = (error as { error?: { errors?: Record<string, unknown> } } | null)?.error
            ?.errors;
          if (
            status === 409 &&
            Array.isArray(fields) &&
            fields.some((code) =>
              [
                'wallet-policy-stale',
                'wallet-hold-expired',
                'wallet-hold-terminal',
                'wallet-tender-mismatch',
              ].includes(code),
            )
          ) {
            this.store.agreed.set(false);
            this.cart.refresh();
            this.store.refreshShipping();
            this.store.submitError.set(message ?? 'checkout.quoteChanged');
            this.edit(3);
            return;
          }
          if (status === 422 && (fields?.['quote_revision'] || fields?.['external_payment_due'])) {
            this.store.refreshAfterQuoteChange();
            return;
          }
          if (status === 422 && fields?.['coupon_code']) {
            this.cart.refresh();
            this.store.refreshShipping();
            this.store.submitError.set(message ?? 'checkout.couponInvalid');
            return;
          }
          if (status === 422 && fields?.['shipping_method_id']) {
            this.store.selectedShippingId.set(null);
            this.store.completeAddress(message ?? 'checkout.noShipping');
            this.scrollTo(2);
            return;
          }
          this.store.submitError.set(message ?? 'checkout.failed');
        },
      });
  }

  couponChanged(): void {
    this.store.submitError.set(null);
    this.store.refreshShipping();
  }

  isFree(cost: string | null | undefined): boolean {
    return isZeroMoney(cost);
  }

  attrs(item: CartItem): string {
    const values = item.variant.attribute_values?.map((value) => value.value).filter(Boolean) ?? [];
    return values.length ? values.join(' / ') : (item.variant.name ?? '');
  }

  paymentHintKey(provider: PaymentProvider | string): string {
    switch (provider) {
      case 'paymob':
        return 'checkout.paymentHints.paymob';
      case 'bank_transfer':
        return 'checkout.paymentHints.bankTransfer';
      case 'cod':
        return 'checkout.paymentHints.cod';
      default:
        return 'checkout.paymentHints.generic';
    }
  }

  private scrollTo(step: CheckoutStep): void {
    setTimeout(() => {
      this.host.nativeElement
        .querySelector(`#co${step}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }
}

function hasFieldErrors(error: unknown): boolean {
  const errors = (error as { error?: { errors?: Record<string, unknown> } } | null)?.error?.errors;
  return !!errors && Object.keys(errors).length > 0;
}
