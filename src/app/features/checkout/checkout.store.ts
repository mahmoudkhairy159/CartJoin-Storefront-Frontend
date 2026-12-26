import { HttpErrorResponse } from '@angular/common/http';
import {
  Injectable,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';

import {
  EMPTY,
  Observable,
  Subscription,
  catchError,
  concatMap,
  filter,
  finalize,
  forkJoin,
  lastValueFrom,
  map,
  of,
  tap,
  throwError,
} from 'rxjs';

import { AccountApi } from '@core/api/account.api';
import { CartApi } from '@core/api/cart.api';
import { CheckoutApi, placedInvoiceId } from '@core/api/checkout.api';
import { AreaLevel } from '@core/api/reference.api';
import { CartStore } from '@core/state/cart.store';
import { PurchaseAvailabilityStore } from '@core/state/purchase-availability.store';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import {
  BasketVersion,
  Cart,
  CartFlashReason,
  CheckoutPayload,
  CheckoutQuote,
  CheckoutResult,
  CheckoutSummary,
  PaymentMethod,
  PaymentProvider,
  ShippingMethod,
} from '@domain/models/commerce.model';
import { AreaEntry, CheckoutAddress, CustomerAddress } from '@domain/models/customer.model';
import { addMoney, compareMoney, maxMoney, percent, subMoney } from '@domain/money';

export type CheckoutStep = 1 | 2 | 3 | 4;

export interface DeliveryDay {
  iso: string;
  date: Date;
}

interface CheckoutAttempt {
  scope: string;
  generation: number;
  guestToken?: string;
  key: string;
  savedAt: number;
  payload: Omit<CheckoutPayload, 'checkout_id'>;
  checkoutId?: string;
  amount: string;
}

const ATTEMPT_STORAGE_KEY = 'noor.storefront.checkout-attempt';
const ATTEMPT_TTL_MS = 30 * 60 * 1000;

// A reference can identify a row in an authorized response. It can never
// authorize a request or reconstruct a confirmation after a page reload.
interface StoredCheckoutAttempt extends BasketVersion {
  key: string;
  savedAt: number;
  checkout_id?: string;
}

function readStoredAttempt(): StoredCheckoutAttempt | null {
  try {
    const value: StoredCheckoutAttempt | null = JSON.parse(
      sessionStorage.getItem(ATTEMPT_STORAGE_KEY) || 'null',
    );
    const uuid = /^[a-f0-9-]{36}$/i;
    if (
      value &&
      uuid.test(value.key) &&
      uuid.test(value.purchase_cycle) &&
      (!value.checkout_id || uuid.test(value.checkout_id)) &&
      Number.isSafeInteger(value.basket_version) &&
      Number.isFinite(value.savedAt) &&
      value.savedAt <= Date.now() &&
      Date.now() - value.savedAt < ATTEMPT_TTL_MS
    ) {
      return value;
    }
  } catch {
    // Invalid JSON or unavailable storage. Server recovery is still available.
  }
  // Purge malformed and legacy records that may contain addresses or credentials.
  return writeStoredAttempt(null);
}

function writeStoredAttempt(attempt: CheckoutAttempt | null): StoredCheckoutAttempt | null {
  const reference = attempt && {
    key: attempt.key,
    savedAt: attempt.savedAt,
    purchase_cycle: attempt.payload.purchase_cycle,
    basket_version: attempt.payload.basket_version,
    checkout_id: attempt.checkoutId,
  };
  try {
    if (reference) {
      sessionStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify(reference));
    } else {
      sessionStorage.removeItem(ATTEMPT_STORAGE_KEY);
    }
  } catch {
    // Private mode, quota or SSR. In-memory retries still use the same key.
  }
  return reference;
}

/**
 * Accordion checkout state. Completed steps collapse into one-line summaries
 * (`step > n`), the active one expands, later ones are dimmed.
 *
 * An unresolved attempt retains its exact payload and key in memory for
 * retries. After a reload, only an opaque hint for server recovery survives.
 */
@Injectable({ providedIn: 'root' })
export class CheckoutStore {
  private readonly accountApi = inject(AccountApi);
  private readonly session = inject(SessionStore);
  private readonly tokens = inject(TokenStorage);
  /** In-flight address-book hydration; completeAddress awaits it. */
  private hydrating: Promise<void> | null = null;
  private shippingRequest: Subscription | null = null;
  private quoteRefreshRequest: Subscription | null = null;
  private readonly cartApi = inject(CartApi);
  private readonly checkoutApi = inject(CheckoutApi);
  private readonly cartStore = inject(CartStore);
  private readonly purchaseAvailability = inject(PurchaseAvailabilityStore);
  readonly owner = computed(() => {
    const signedIn = this.session.isAuthenticated();
    if (!signedIn) this.tokens.guestRevision();
    return {
      scope: this.purchaseAvailability.scope(),
      generation: this.session.generation(),
      guestToken: signedIn ? undefined : this.tokens.readGuest()?.token,
      signedIn,
    };
  });
  private readonly pendingAttempt = signal<CheckoutAttempt | null>(null);
  private readonly sendingAttempt = signal<CheckoutAttempt | null>(null);
  private readonly blockedGuestAttempt = signal<CheckoutAttempt | null>(null);
  private readonly changedQuote = signal<{
    scope: string;
    revision?: string;
    amount: string;
    tenderChanged?: boolean;
  } | null>(null);
  private readonly refreshingChangedQuote = signal(false);
  readonly flashQuoteReasons = signal<Partial<Record<number, CartFlashReason>>>({});
  private readonly currentAttempt = computed(() => {
    const attempt = this.pendingAttempt();
    return attempt?.scope === this.purchaseAvailability.scope() &&
      attempt.generation === this.session.generation()
      ? attempt
      : null;
  });

  readonly step = signal<CheckoutStep>(1);
  private readonly reference = signal(readStoredAttempt());
  readonly recoveryRevision = signal(0);
  readonly resumedInvoiceId = signal<number | null>(null);

  isInterrupted(candidate: CheckoutSummary): boolean {
    const stored = this.reference();
    return (
      !!stored &&
      Date.now() - stored.savedAt < ATTEMPT_TTL_MS &&
      candidate.purchase_cycle === stored.purchase_cycle &&
      (!stored.checkout_id || candidate.checkout_id === stored.checkout_id)
    );
  }

  reconcile(candidates: CheckoutSummary[]): void {
    const match = candidates.find((candidate) => this.isInterrupted(candidate));
    if (this.submitting() || !match || match.status === 'open') return;
    // The server resolved this exact reference. Never pick an order based
    // on age, amount, or the contents of a new cart.
    if (this.currentAttempt()) this.reset(true);
    this.resumedInvoiceId.set(match.invoice_id);
    if (match.invoice_id && this.cartStore.cart()?.purchase_cycle === match.purchase_cycle) {
      this.cartStore.refresh();
    }
  }

  /* ---------- 1 · address ---------- */
  readonly addresses = signal<(CustomerAddress & { entered?: CheckoutAddress })[]>([]);
  readonly addressesLoading = linkedSignal({ source: this.owner, computation: () => false });
  readonly selectedAddressId = signal<number | null>(null);
  readonly newAddress = signal<CheckoutAddress | null>(null);
  readonly billingSame = signal(true);
  readonly billingAddress = signal<CheckoutAddress | null>(null);

  /* ---------- 2 · delivery ---------- */
  readonly shippingMethods = signal<ShippingMethod[]>([]);
  readonly shippingLoading = signal(false);
  readonly selectedShippingId = signal<number | null>(null);
  readonly preferredDay = signal<string | null>(null);

  /* ---------- 3 · payment ---------- */
  readonly paymentMethods = signal<PaymentMethod[]>([]);
  readonly paymentLoading = linkedSignal({ source: this.owner, computation: () => false });
  readonly expressApplePay = signal(false);
  readonly selectedPayment = signal<PaymentProvider | null>(null);

  /* ---------- 4 · review ---------- */
  readonly agreed = signal(false);
  readonly canRetry = computed(() => this.currentAttempt() !== null);
  readonly guestRecoveryRequired = computed(() => {
    const attempt = this.currentAttempt();
    return attempt !== null && attempt === this.blockedGuestAttempt();
  });
  readonly purchasesPaused = this.purchaseAvailability.paused;
  readonly submitting = computed(
    () => this.sendingAttempt()?.scope === this.purchaseAvailability.scope(),
  );
  readonly submitError = signal<string | null>(null);
  private readonly lastPlacement = signal<{
    result: CheckoutResult;
    scope: string;
    guestToken?: string;
  } | null>(null);
  readonly lastResult = () => {
    const placement = this.lastPlacement();
    if (!placement || placement.scope !== this.purchaseAvailability.scope()) return null;
    if (placement.guestToken && placement.guestToken !== this.tokens.readGuest()?.token)
      return null;
    return placement.result;
  };
  readonly contactEmail = signal('');

  readonly selectedAddress = computed(
    () => this.addresses().find((address) => address.id === this.selectedAddressId()) ?? null,
  );
  readonly shippingAddress = computed<CheckoutAddress | null>(() => {
    const saved = this.selectedAddress();
    if (saved?.entered) return saved.entered;
    return saved
      ? toCheckoutAddress(saved, this.session.customer()?.name, this.session.customer()?.phone)
      : this.newAddress();
  });
  readonly selectedShipping = computed(
    () => this.shippingMethods().find((method) => method.id === this.selectedShippingId()) ?? null,
  );
  readonly quote = computed(() => this.selectedShipping()?.quote ?? null);
  readonly quoteBeforeChange = computed(() => {
    const change = this.changedQuote();
    return change?.scope === this.purchaseAvailability.scope() ? change : null;
  });
  readonly quoteReviewBlocked = computed(() => {
    const change = this.quoteBeforeChange();
    return (
      this.refreshingChangedQuote() ||
      (!!change &&
        (!this.quote()?.revision ||
          (!change.tenderChanged && this.quote()?.revision === change.revision)))
    );
  });
  readonly selectedPaymentMethod = computed(
    () =>
      this.paymentMethods().find((method) => method.provider === this.selectedPayment()) ?? null,
  );
  readonly deliveryDays = computed<DeliveryDay[]>(() => {
    const today = new Date();
    return Array.from({ length: 6 }, (_, index) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + index + 1);
      return { iso: date.toISOString().slice(0, 10), date };
    });
  });
  readonly selectedDay = computed(
    () => this.deliveryDays().find((day) => day.iso === this.preferredDay()) ?? null,
  );
  readonly giftCardTotal = computed(
    () =>
      this.quote()?.gift_card_total ??
      this.cartStore.cart()?.gift_card_total ??
      addMoney(...(this.cartStore.cart()?.gift_card_applications ?? []).map((card) => card.amount)),
  );
  /**
   * The amount the server will charge. `external_payment_due` is the server's
   * own net figure; when the quote omits it, the gross total is reduced by
   * the wallet, loyalty and gift-card amounts the quote (or cart) already
   * reports — "Place order" never shows a gross figure with tenders applied.
   */
  readonly payable = computed(() => {
    const quote = this.quote();
    if (quote?.external_payment_due !== undefined) return quote.external_payment_due;
    const cart = this.cartStore.cart();
    const gross = quote?.grand_total ?? cart?.grand_total ?? '0.00';
    return maxMoney('0.00', subMoney(gross, this.tenderTotal(quote, cart)));
  });
  readonly requiresExternalPayment = computed(() => compareMoney(this.payable(), '0.00') > 0);
  constructor() {
    let owner = this.owner();
    effect(() => {
      const current = this.owner();
      if (current === owner) return;
      const changedSession =
        owner.generation !== current.generation || owner.scope !== current.scope;
      const lostGuest = !!owner.guestToken && owner.guestToken !== current.guestToken;
      owner = current;
      if (!changedSession && !lostGuest) return;
      untracked(() => {
        this.reset();
        this.sendingAttempt.set(null);
        this.lastPlacement.set(null);
        this.addresses.set([]);
        this.selectedAddressId.set(null);
        this.paymentMethods.set([]);
        this.selectedPayment.set(null);
      });
    });
  }

  /** Tender amounts the quote already reports, with the cart as fallback. */
  private tenderTotal(quote: CheckoutQuote | null, cart: Cart | null): string {
    return addMoney(
      quote?.loyalty_discount_total ?? cart?.loyalty_redemption?.value,
      this.giftCardTotal(),
      quote?.wallet_tender_total ?? cart?.wallet_applied,
    );
  }

  private remember(attempt: CheckoutAttempt | null): void {
    this.pendingAttempt.set(attempt);
    this.reference.set(writeStoredAttempt(attempt));
  }

  private sameOwner(attempt: CheckoutAttempt): boolean {
    return (
      this.currentAttempt() === attempt &&
      (attempt.guestToken
        ? !this.session.isAuthenticated() && this.tokens.readGuest()?.token === attempt.guestToken
        : this.session.isAuthenticated())
    );
  }

  readonly vendorSplit = computed(() => {
    const subtotal = this.cartStore.cart()?.subtotal ?? '0';
    return this.cartStore.vendorGroups().map((group) => {
      const total = addMoney(...group.items.map((item) => item.line_total));
      return {
        vendorId: group.items[0]?.product.vendor?.id ?? 0,
        vendorName: group.vendorName,
        items: group.items,
        total,
        share: percent(total, subtotal),
      };
    });
  });

  loadAddresses(): void {
    if (!this.session.isAuthenticated()) {
      this.addresses.set([]);
      this.addressesLoading.set(false);
      return;
    }
    if (this.addressesLoading()) {
      return;
    }
    const owner = this.owner();
    this.addressesLoading.set(true);
    this.accountApi
      .addresses()
      .pipe(
        finalize(() => {
          if (owner === this.owner()) this.addressesLoading.set(false);
        }),
      )
      .subscribe({
        next: (addresses) => {
          if (owner !== this.owner()) return;
          const previous = new Map(this.addresses().map((address) => [address.id, address]));
          const selected = this.selectedAddress();
          const refreshed = addresses.map((address) => {
            const saved = previous.get(address.id);
            return saved?.entered && sameDeliveryDetails(saved, address)
              ? { ...address, entered: saved.entered }
              : address;
          });
          this.addresses.set(refreshed);
          if (selected && !this.submitting() && !this.canRetry()) {
            const current = this.selectedAddress();
            if (!current || !sameDeliveryDetails(selected, current)) this.recheckAddress();
          }
          if (this.selectedAddressId() === null && !this.newAddress()) {
            const preferred =
              addresses.find((address) => address.is_default_shipping) ?? addresses[0];
            this.selectedAddressId.set(preferred?.id ?? null);
          }
          // Older address books supply only area IDs. Keep any address saved
          // while those lookups were in flight.
          this.hydrating = lastValueFrom(
            forkJoin(addresses.map((address) => this.hydrateAddress(address))),
          )
            .then((hydrated) => {
              if (owner !== this.owner()) return;
              const resolved = new Map(addresses.map((address, index) => [address, hydrated[index]]));
              this.addresses.update((current) =>
                current.map((address) => resolved.get(address) ?? address),
              );
            })
            .catch(() => undefined);
        },
        error: () => undefined,
      });
  }

  /** Resolve country/state/city objects for a saved address (ids only from the API). */
  private hydrateAddress(address: CustomerAddress): Observable<CustomerAddress> {
    const resolve = (level: AreaLevel, id: number | undefined, embedded?: AreaEntry | null) =>
      // A missing key is a legacy response. Explicit null means unavailable.
      embedded !== undefined || !id
        ? of(embedded ?? null)
        : this.accountApi.area(level, id).pipe(catchError(() => of(null)));

    return forkJoin({
      country: resolve('countries', address.country_id, address.country),
      state: resolve('states', address.state_id, address.state),
      city: resolve('cities', address.city_id, address.city),
    }).pipe(
      map((areas) => ({
        ...address,
        ...areas,
        address_line_1: address.address ?? address.address_line_1,
      })),
    );
  }

  loadPaymentMethods(): void {
    if (this.paymentLoading() || this.paymentMethods().length) {
      return;
    }
    const owner = this.owner();
    this.paymentLoading.set(true);
    this.checkoutApi
      .paymentMethods()
      .pipe(
        finalize(() => {
          if (owner === this.owner()) this.paymentLoading.set(false);
        }),
      )
      .subscribe({
        next: (methods) => {
          if (owner !== this.owner()) return;
          methods = owner.signedIn
            ? methods
            : methods.filter((method) => method.provider === 'cod');
          this.paymentMethods.set(methods);
          if (!this.selectedPayment() && methods[0]) {
            this.selectedPayment.set(methods[0].provider);
          }
        },
        error: () => undefined,
      });
  }

  selectAddress(id: number): void {
    this.selectedAddressId.set(id);
    this.newAddress.set(null);
  }

  useNewAddress(address: CheckoutAddress): void {
    this.newAddress.set(address);
    this.selectedAddressId.set(null);
  }

  addSavedAddress(address: CustomerAddress, entered: CheckoutAddress): void {
    // Saving combines street lines and omits the recipient. Keep the exact
    // checkout fields for this purchase while the saved address is unchanged.
    this.addresses.update((list) => [
      unavailableArea(address) ? address : { ...address, entered },
      ...list.filter((entry) => entry.id !== address.id),
    ]);
    this.selectAddress(address.id);
  }

  private recheckAddress(): void {
    this.shippingRequest?.unsubscribe();
    this.shippingMethods.set([]);
    this.selectedShippingId.set(null);
    this.agreed.set(false);
    this.goTo(1);
  }

  /** A checkout requires a country code and both area names, even for an address-book entry. */
  checkDeliveryArea(address: CheckoutAddress): boolean {
    if (/^[a-z]{2}$/i.test(address.country) && address.state?.trim() && address.city?.trim()) {
      if (this.submitError() === 'checkout.completeAddressArea') this.submitError.set(null);
      return true;
    }
    this.recheckAddress();
    this.submitError.set('checkout.completeAddressArea');
    return false;
  }

  /** Step 1 → 2: quote shipping for the chosen address. */
  async completeAddress(message: string | null = null): Promise<boolean> {
    const owner = this.owner();
    await this.hydrating;
    const address = this.shippingAddress();
    if (owner !== this.owner() || !address || !this.checkDeliveryArea(address)) return false;
    this.refreshShipping();
    if (!this.preferredDay()) {
      this.preferredDay.set(this.deliveryDays()[1]?.iso ?? null);
    }
    this.goTo(2);
    this.submitError.set(message);
    return true;
  }

  refreshShipping(): void {
    const address = this.shippingAddress();
    if (!address || !this.checkDeliveryArea(address)) return;

    this.agreed.set(false);
    this.shippingRequest?.unsubscribe();
    this.shippingLoading.set(true);
    const scope = this.purchaseAvailability.scope();
    this.shippingRequest = this.cartApi
      .shippingEstimate({
        address: {
          country: address.country,
          region: address.state,
          city: address.city,
          postal_code: address.postal_code,
        },
      })
      .pipe(finalize(() => this.shippingLoading.set(false)))
      .subscribe({
        next: (methods) => {
          if (scope !== this.purchaseAvailability.scope()) return;
          this.shippingMethods.set(methods);
          if (!methods.some((method) => method.id === this.selectedShippingId())) {
            this.selectedShippingId.set(methods[0]?.id ?? null);
          }
        },
        error: () => {
          if (scope !== this.purchaseAvailability.scope()) return;
          this.shippingMethods.set([]);
          this.selectedShippingId.set(null);
        },
      });
  }

  refreshAfterQuoteChange(): void {
    this.agreed.set(false);
    const scope = this.purchaseAvailability.scope();
    if (!this.quoteBeforeChange()) {
      this.changedQuote.set({ scope, amount: this.payable() });
    }
    this.shippingRequest?.unsubscribe();
    this.quoteRefreshRequest?.unsubscribe();
    this.refreshingChangedQuote.set(true);
    this.submitError.set('checkout.quoteChanged');
    this.quoteRefreshRequest = this.cartStore
      .reload()
      .pipe(finalize(() => this.refreshingChangedQuote.set(false)))
      .subscribe({
        next: (cart) => {
          if (scope !== this.purchaseAvailability.scope()) return;
          if (cart?.items.length) {
            this.refreshShipping();
          } else {
            this.shippingMethods.set([]);
            this.selectedShippingId.set(null);
          }
        },
        error: () => {
          if (scope !== this.purchaseAvailability.scope()) return;
          this.shippingMethods.set([]);
          this.selectedShippingId.set(null);
          this.submitError.set('checkout.quoteRefreshFailed');
        },
      });
  }

  goTo(step: CheckoutStep): void {
    this.step.set(step);
    this.submitError.set(null);
    if (step !== 4) this.agreed.set(false);
  }

  submit(): Observable<CheckoutResult | undefined> {
    if (this.submitting()) return of(undefined);
    const previous = this.currentAttempt();
    if (previous) return this.send(previous);
    if (
      !this.agreed() ||
      this.purchasesPaused() ||
      this.shippingLoading() ||
      this.quoteReviewBlocked()
    )
      return of(undefined);

    const signedIn = this.session.isAuthenticated();
    const guestToken = signedIn ? undefined : this.tokens.readGuest()?.token;
    if (!signedIn && !guestToken) {
      this.submitError.set('checkout.guestBasketExpired');
      return of(undefined);
    }

    const shipping = this.shippingAddress();
    if (shipping && !this.checkDeliveryArea(shipping)) return of(undefined);
    const shippingMethodId = this.selectedShippingId();
    const payment = this.selectedPayment();
    if (!shipping || shippingMethodId === null || (this.requiresExternalPayment() && !payment)) {
      throw new Error('checkout incomplete');
    }
    // Every attempt binds the server's quote revision; without one, refresh
    // the quote instead of submitting an unpriced order.
    const quote = this.quote();
    if (
      !quote?.revision ||
      !quote.purchase_cycle ||
      !quote.tender_revision ||
      quote.basket_version == null
    ) {
      this.submitError.set('checkout.quoteMissing');
      this.refreshShipping();
      return of(undefined);
    }
    const cart = this.cartStore.cart();
    if (
      cart?.purchase_cycle !== quote.purchase_cycle ||
      cart.basket_version !== quote.basket_version
    ) {
      this.agreed.set(false);
      this.refreshAfterQuoteChange();
      return of(undefined);
    }
    const payload: CheckoutAttempt['payload'] = {
      purchase_cycle: quote.purchase_cycle,
      basket_version: quote.basket_version,
      tender_revision: quote.tender_revision,
      wallet_hold_public_id: this.cartStore.cart()?.wallet_hold_public_id ?? null,
      shipping_method_id: shippingMethodId,
      quoted_shipping_cost: this.selectedShipping()?.cost,
      quote_revision: quote.revision,
      quoted_external_payment_due: this.payable(),
      ...(payment &&
        this.requiresExternalPayment() && {
          payment_method:
            this.expressApplePay() && payment === 'paymob' ? 'paymob_apple_pay' : payment,
        }),
      shipping_address: shipping,
      billing_address: this.billingSame() ? shipping : (this.billingAddress() ?? shipping),
      email: this.contactEmail().trim() || undefined,
    };
    const day = this.selectedDay();
    if (day) {
      // TODO(backend): dedicated `preferred_delivery_date` field; carried in notes until then.
      payload.notes = `Preferred delivery day: ${day.iso}`;
    }
    const attempt: CheckoutAttempt = {
      scope: this.purchaseAvailability.scope(),
      generation: this.session.generation(),
      savedAt: Date.now(),
      key: crypto.randomUUID(),
      payload: structuredClone(payload),
      amount: this.payable(),
      guestToken,
    };
    this.blockedGuestAttempt.set(null);
    this.remember(attempt);
    return this.send(attempt);
  }

  private send(attempt: CheckoutAttempt): Observable<CheckoutResult | undefined> {
    if (!this.sameOwner(attempt)) {
      this.blockedGuestAttempt.set(attempt);
      return of(undefined);
    }
    this.changedQuote.set(null);
    this.flashQuoteReasons.set({});
    this.sendingAttempt.set(attempt);
    this.submitError.set(null);
    const { purchase_cycle, basket_version } = attempt.payload;
    const version = { purchase_cycle, basket_version };
    const checkoutId = attempt.checkoutId
      ? of(attempt.checkoutId)
      : this.checkoutApi.start(version, attempt.key, attempt.guestToken).pipe(
          filter(() => this.sameOwner(attempt)),
          map((started) => {
            if (
              !started ||
              started.purchase_cycle !== purchase_cycle ||
              started.basket_version !== basket_version ||
              started.status !== 'open' ||
              !started.checkout_id
            ) {
              this.reset(true);
              this.submitError.set('checkout.reviewRecovery');
              this.recoveryRevision.update((value) => value + 1);
              this.cartStore.refresh();
              return null;
            }
            attempt.checkoutId = started.checkout_id;
            this.remember(attempt);
            return started.checkout_id;
          }),
        );
    return checkoutId.pipe(
      concatMap((id) =>
        id && this.sameOwner(attempt)
          ? this.checkoutApi.checkout(
              { ...attempt.payload, checkout_id: id },
              attempt.key,
              attempt.guestToken,
            )
          : EMPTY,
      ),
      filter(() => this.sameOwner(attempt)),
      catchError((error: unknown) => {
        if (!this.sameOwner(attempt)) return EMPTY;
        if (attempt.guestToken && error instanceof HttpErrorResponse && error.status === 404) {
          this.blockedGuestAttempt.set(attempt);
          this.recoveryRevision.update((value) => value + 1);
          return EMPTY;
        }
        return throwError(() => error);
      }),
      tap({
        next: (result) => {
          if (!result?.invoice?.id) {
            this.recoveryRevision.update((value) => value + 1);
            return;
          }
          this.remember(null);
          this.resumedInvoiceId.set(null);
          this.lastPlacement.set({ result, scope: attempt.scope, guestToken: attempt.guestToken });
          this.syncConsumedCart(attempt);
        },
        error: (error: unknown) => this.failed(attempt, error),
      }),
      finalize(() => {
        if (this.sendingAttempt() === attempt) this.sendingAttempt.set(null);
      }),
    );
  }

  private syncConsumedCart(attempt: CheckoutAttempt): void {
    // A delayed success for A must not erase a cart already refilled for B.
    if (this.cartStore.cart()?.purchase_cycle === attempt.payload.purchase_cycle) {
      this.cartStore.refresh();
    }
  }

  private failed(attempt: CheckoutAttempt, error: unknown): void {
    this.recoveryRevision.update((value) => value + 1);
    const invoiceId = placedInvoiceId(error);
    if (invoiceId !== null) {
      // Only the payment failed. Keep the durable reference and stop POSTing.
      this.reset(true);
      this.resumedInvoiceId.set(invoiceId);
      this.agreed.set(false);
      this.syncConsumedCart(attempt);
      return;
    }
    if (!(error instanceof HttpErrorResponse)) return;
    this.purchaseAvailability.recordDenial(error, attempt.scope);
    // A competing transaction may still commit. Keep the frozen request and
    // key while the recovery view checks this exact checkout.
    if (error.status === 409 && error.error?.errors?.code === 'checkout_pending') return;
    if (error.status === 409 && error.error?.errors?.code === 'idempotency_conflict') {
      // Another tab may already have confirmed this checkout with different
      // details. Keep its reference and let the buyer inspect that result.
      this.reset(true);
      this.submitError.set('checkout.reviewRecovery');
      this.syncConsumedCart(attempt);
      return;
    }
    if (![400, 409, 410, 422].includes(error.status)) return;
    this.agreed.set(false);
    this.remember(null);
    this.resumedInvoiceId.set(null);
    const fields = error.error?.errors;
    this.changedQuote.set({
      scope: attempt.scope,
      revision: fields?.quote_revision ? attempt.payload.quote_revision : undefined,
      amount: attempt.amount,
      tenderChanged: !!fields?.external_payment_due,
    });
    this.flashQuoteReasons.set(fields?.flash_sale ?? {});
    this.refreshAfterQuoteChange();
  }

  /** After a placed order, go back to step 1 and keep the address book. */
  reset(preserveReference = false): void {
    this.addresses.update((addresses) => addresses.map(({ entered, ...saved }) => saved));
    this.shippingRequest?.unsubscribe();
    this.shippingRequest = null;
    this.quoteRefreshRequest?.unsubscribe();
    this.quoteRefreshRequest = null;
    this.changedQuote.set(null);
    this.flashQuoteReasons.set({});
    this.step.set(1);
    this.newAddress.set(null);
    this.shippingMethods.set([]);
    this.selectedShippingId.set(null);
    this.preferredDay.set(null);
    this.agreed.set(false);
    this.submitError.set(null);
    if (preserveReference) this.pendingAttempt.set(null);
    else this.remember(null);
    this.contactEmail.set('');
    this.billingSame.set(true);
    this.billingAddress.set(null);
    this.expressApplePay.set(false);
    this.resumedInvoiceId.set(null);
    this.blockedGuestAttempt.set(null);
  }
}

function unavailableArea(address: CustomerAddress): boolean {
  return address.country === null || address.state === null || address.city === null;
}

function sameDeliveryDetails(left: CustomerAddress, right: CustomerAddress): boolean {
  return !unavailableArea(right) &&
    left.id === right.id &&
    left.address_line_1 === right.address_line_1 &&
    left.address_line_2 === right.address_line_2 &&
    left.phone === right.phone &&
    left.postal_code === right.postal_code &&
    (left.country_id ?? left.country?.id) === (right.country_id ?? right.country?.id) &&
    (left.state_id ?? left.state?.id) === (right.state_id ?? right.state?.id) &&
    (left.city_id ?? left.city?.id) === (right.city_id ?? right.city?.id);
}

export function toCheckoutAddress(
  address: CustomerAddress,
  holderName?: string,
  holderPhone?: string | null,
): CheckoutAddress {
  // The backend's address book stores no recipient name, but checkout
  // validation requires one — fall back to the account holder's name.
  const [first = '', ...rest] = (holderName ?? address.first_name ?? '').trim().split(/\s+/);
  const lastName = rest.length ? rest.join(' ') : (address.last_name ?? '');
  return {
    first_name: address.first_name || first,
    last_name: lastName,
    phone: address.phone || holderPhone || '',
    address_line_1: address.address_line_1,
    address_line_2: address.address_line_2 ?? undefined,
    city: address.city?.name ?? '',
    state: address.state?.name ?? '',
    country: address.country?.code ?? '',
    postal_code: address.postal_code ?? undefined,
  };
}

/** One-line summary used by the collapsed address step and account address cards. */
export function addressLine(address: CheckoutAddress | CustomerAddress): string {
  const city =
    'city' in address && typeof address.city === 'object'
      ? address.city?.name
      : (address as CheckoutAddress).city;
  const state =
    'state' in address && typeof address.state === 'object'
      ? address.state?.name
      : (address as CheckoutAddress).state;
  return [address.address_line_1, address.address_line_2, city, state, address.postal_code]
    .filter(Boolean)
    .join(', ');
}
