import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import {
  EMPTY,
  Observable,
  Subscription,
  catchError,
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
import { CheckoutApi } from '@core/api/checkout.api';
import { AreaLevel } from '@core/api/reference.api';
import { CartStore } from '@core/state/cart.store';
import { PurchaseAvailabilityStore } from '@core/state/purchase-availability.store';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import {
  Cart,
  CartFlashReason,
  CheckoutPayload,
  CheckoutQuote,
  CheckoutResult,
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
  key: string;
  /** The exact submitted request; a restored attempt re-resolves addresses. */
  payload: Omit<CheckoutPayload, 'shipping_address' | 'billing_address'> &
    Partial<Pick<CheckoutPayload, 'shipping_address' | 'billing_address'>>;
  amount: string;
  guestToken?: string;
  /** Known once the server reports the invoice committed despite an error. */
  invoiceId?: number | null;
}

const ATTEMPT_STORAGE_KEY = 'noor.storefront.checkout-attempt';
/** Stored attempts expire: a half-hour-old pending order is stale. */
const ATTEMPT_TTL_MS = 30 * 60 * 1000;

/**
 * What survives a refresh: only the fields needed to replay the attempt.
 * The guest token is never written down (re-read from `TokenStorage`);
 * saved addresses are referenced by id and rebuilt from the address book;
 * only a typed address — which the server cannot give back — is kept.
 */
interface StoredCheckoutAttempt {
  savedAt: number;
  scope: string;
  key: string;
  amount: string;
  payload: Omit<CheckoutPayload, 'shipping_address' | 'billing_address'>;
  step?: CheckoutStep;
  /** The attempt was placed under a guest credential (re-bound on restore). */
  guest?: boolean;
  invoiceId?: number | null;
  /** Address-book id of the shipping address; the book is the server copy. */
  shippingAddressId?: number;
  /** Typed (unsaved) addresses cannot be recovered from the server. */
  typedShippingAddress?: CheckoutAddress;
  typedBillingAddress?: CheckoutAddress;
}

function isCheckoutStep(value: unknown): value is CheckoutStep {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

function isCheckoutAddress(value: unknown): value is CheckoutAddress {
  if (!value || typeof value !== 'object') return false;
  const address = value as Partial<CheckoutAddress>;
  return (
    typeof address.first_name === 'string' &&
    typeof address.last_name === 'string' &&
    typeof address.phone === 'string' &&
    typeof address.address_line_1 === 'string' &&
    typeof address.city === 'string' &&
    typeof address.state === 'string' &&
    typeof address.country === 'string'
  );
}

function isReplayablePayload(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Partial<CheckoutPayload>;
  return (
    Number.isSafeInteger(payload.shipping_method_id) &&
    typeof payload.quote_revision === 'string' &&
    payload.quote_revision.length > 0
  );
}

/** Read, validate and TTL-check the stored attempt against the live scope. */
function readStoredAttempt(scope: string): StoredCheckoutAttempt | null {
  try {
    const raw = sessionStorage.getItem(ATTEMPT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCheckoutAttempt> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt) ||
      Date.now() - parsed.savedAt > ATTEMPT_TTL_MS ||
      typeof parsed.scope !== 'string' ||
      parsed.scope !== scope ||
      typeof parsed.key !== 'string' ||
      !parsed.key ||
      typeof parsed.amount !== 'string' ||
      !isReplayablePayload(parsed.payload)
    ) {
      return null;
    }
    if (parsed.step !== undefined && !isCheckoutStep(parsed.step)) return null;
    // Never carry a credential forward, even from an older stored shape.
    delete (parsed as { guestToken?: unknown }).guestToken;
    return parsed as StoredCheckoutAttempt;
  } catch {
    return null;
  }
}

function writeStoredAttempt(attempt: StoredCheckoutAttempt | null): void {
  try {
    if (attempt) {
      sessionStorage.setItem(ATTEMPT_STORAGE_KEY, JSON.stringify(attempt));
    } else {
      sessionStorage.removeItem(ATTEMPT_STORAGE_KEY);
    }
  } catch {
    // Private mode, quota or SSR — the in-memory attempt still governs this session.
  }
}

/**
 * Accordion checkout state. Completed steps collapse into one-line summaries
 * (`step > n`), the active one expands, later ones are dimmed. Everything the
 * customer typed survives a failed submit — the store is root-scoped and only
 * `reset()` (after a placed order) clears it.
 *
 * An unresolved attempt retains its exact payload and key so it can recover
 * the existing invoice after an interrupted response.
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
    return attempt?.scope === this.purchaseAvailability.scope() ? attempt : null;
  });

  readonly step = signal<CheckoutStep>(1);
  /** Invoice id recovered from storage after a refresh mid-attempt. */
  readonly resumedInvoiceId = signal<number | null>(null);

  /* ---------- 1 · address ---------- */
  readonly addresses = signal<CustomerAddress[]>([]);
  readonly addressesLoading = signal(false);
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
  readonly paymentLoading = signal(false);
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
  /** Session generation at construction; a change (sign-in/out) voids the attempt. */
  private readonly initialGeneration = this.session.generation();
  constructor() {
    // A refresh mid-attempt resumes the exact payload, key and step so the
    // shopper sees their order instead of an empty cart. Only an attempt
    // stored under the current purchase scope — and still fresh — is restored.
    const stored = readStoredAttempt(this.purchaseAvailability.scope());
    if (stored) {
      // The guest token is never persisted: a guest attempt is re-bound to the
      // stored guest credential, and dropped when there is none to bind to.
      const guestToken = stored.guest ? this.tokens.readGuest()?.token : undefined;
      if (stored.guest && !guestToken) {
        writeStoredAttempt(null);
      } else {
        const payload: CheckoutAttempt['payload'] = {
          ...stored.payload,
          ...(stored.typedShippingAddress && { shipping_address: stored.typedShippingAddress }),
          ...(stored.typedBillingAddress && { billing_address: stored.typedBillingAddress }),
        };
        this.pendingAttempt.set({
          scope: stored.scope,
          key: stored.key,
          payload,
          amount: stored.amount,
          guestToken,
          invoiceId: stored.invoiceId ?? null,
        });
        // Saved addresses are re-resolved from the address book once it
        // loads; typed addresses are restored verbatim.
        if (stored.shippingAddressId !== undefined) {
          this.selectedAddressId.set(stored.shippingAddressId);
        } else if (stored.typedShippingAddress) {
          this.newAddress.set(stored.typedShippingAddress);
        }
        this.billingAddress.set(stored.typedBillingAddress ?? null);
        this.billingSame.set(!stored.typedBillingAddress);
        this.contactEmail.set(stored.payload.email ?? '');
        this.resumedInvoiceId.set(stored.invoiceId ?? null);
        if (stored.step) {
          this.step.set(stored.step);
        }
      }
    }

    // Sign-out or any other session change voids a stored attempt: the
    // new session is not the actor that placed it.
    effect(() => {
      if (this.session.generation() === this.initialGeneration) return;
      untracked(() => {
        this.pendingAttempt.set(null);
        this.resumedInvoiceId.set(null);
        writeStoredAttempt(null);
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

  /** Keep the persisted attempt in sync with the in-memory one. */
  private persistAttempt(): void {
    const attempt = this.pendingAttempt();
    if (!attempt) {
      writeStoredAttempt(null);
      return;
    }
    const { shipping_address, billing_address, ...payload } = attempt.payload;
    void shipping_address;
    void billing_address;
    const typedShipping =
      this.selectedAddressId() === null ? (this.newAddress() ?? undefined) : undefined;
    writeStoredAttempt({
      savedAt: Date.now(),
      scope: attempt.scope,
      key: attempt.key,
      amount: attempt.amount,
      payload,
      step: this.step(),
      guest: !!attempt.guestToken,
      invoiceId: attempt.invoiceId ?? null,
      shippingAddressId: this.selectedAddressId() ?? undefined,
      typedShippingAddress: typedShipping,
      typedBillingAddress: this.billingSame() ? undefined : (this.billingAddress() ?? undefined),
    });
  }

  /**
   * Fill in the addresses a stored attempt deliberately omits: the shipping
   * address resolves from the address book via `selectedAddressId`, the
   * billing address from the restored typed copy. Null when neither can be
   * rebuilt (e.g. the saved address was deleted server-side).
   */
  private replayPayload(attempt: CheckoutAttempt): CheckoutPayload | null {
    const shipping = attempt.payload.shipping_address ?? this.shippingAddress();
    if (!shipping) return null;
    const billing =
      attempt.payload.billing_address ??
      (this.billingSame() ? shipping : (this.billingAddress() ?? shipping));
    return { ...attempt.payload, shipping_address: shipping, billing_address: billing };
  }

  /** Record the invoice the server committed even though the request failed. */
  private attachInvoiceId(id: number): void {
    const attempt = this.pendingAttempt();
    if (!attempt) return;
    this.pendingAttempt.set({ ...attempt, invoiceId: id });
    this.resumedInvoiceId.set(id);
    this.persistAttempt();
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
    this.addressesLoading.set(true);
    this.accountApi
      .addresses()
      .pipe(finalize(() => this.addressesLoading.set(false)))
      .subscribe({
        next: (addresses) => {
          this.addresses.set(addresses);
          if (this.selectedAddressId() === null && !this.newAddress()) {
            const preferred =
              addresses.find((address) => address.is_default_shipping) ?? addresses[0];
            this.selectedAddressId.set(preferred?.id ?? null);
          }
          // The resource carries area ids only; resolve the country/state/city
          // objects (and the street string into address_line_1) so shipping
          // estimates and the order payload get real names instead of ''.
          // completeAddress() awaits this promise so the estimate can never
          // fire on a half-hydrated address.
          this.hydrating = lastValueFrom(
            forkJoin(addresses.map((address) => this.hydrateAddress(address))),
          )
            .then((hydrated) => this.addresses.set(hydrated))
            .catch(() => undefined);
        },
        error: () => undefined,
      });
  }

  /** Resolve country/state/city objects for a saved address (ids only from the API). */
  private hydrateAddress(address: CustomerAddress): Observable<CustomerAddress> {
    const resolve = (level: AreaLevel, id: number | undefined, embedded?: AreaEntry | null) =>
      embedded || !id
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
    this.paymentLoading.set(true);
    this.checkoutApi
      .paymentMethods()
      .pipe(finalize(() => this.paymentLoading.set(false)))
      .subscribe({
        next: (methods) => {
          methods = this.session.isAuthenticated()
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

  addSavedAddress(address: CustomerAddress): void {
    this.addresses.update((list) => [address, ...list.filter((entry) => entry.id !== address.id)]);
    this.selectAddress(address.id);
  }

  /** Step 1 → 2: quote shipping for the chosen address. */
  completeAddress(message: string | null = null): void {
    const run = (): void => {
      if (!this.shippingAddress()) return;
      this.refreshShipping();
      if (!this.preferredDay()) {
        this.preferredDay.set(this.deliveryDays()[1]?.iso ?? null);
      }
      this.goTo(2);
      this.submitError.set(message);
    };
    // Hydration is async; quoting an un-hydrated address sends an empty
    // country and lands on "no delivery option". Await it, then quote.
    void (this.hydrating ?? Promise.resolve()).then(() => run());
  }

  refreshShipping(): void {
    const address = this.shippingAddress();
    if (!address) return;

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
    const scope = this.purchaseAvailability.scope();
    if (!this.quoteBeforeChange()) {
      this.changedQuote.set({ scope, revision: this.quote()?.revision, amount: this.payable() });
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
    this.persistAttempt();
  }

  submit(): Observable<CheckoutResult | undefined> {
    if (this.submitting()) return of(undefined);
    const previous = this.currentAttempt();
    if (previous) return this.send(previous);
    if (this.purchasesPaused() || this.shippingLoading() || this.quoteReviewBlocked())
      return of(undefined);

    const signedIn = this.session.isAuthenticated();
    const guestToken = signedIn ? undefined : this.tokens.readGuest()?.token;
    if (!signedIn && !guestToken) {
      this.submitError.set('checkout.guestBasketExpired');
      return of(undefined);
    }

    const shipping = this.shippingAddress();
    const shippingMethodId = this.selectedShippingId();
    const payment = this.selectedPayment();
    if (!shipping || shippingMethodId === null || (this.requiresExternalPayment() && !payment)) {
      throw new Error('checkout incomplete');
    }
    // Every attempt binds the server's quote revision; without one, refresh
    // the quote instead of submitting an unpriced order.
    const revision = this.quote()?.revision;
    if (!revision) {
      this.submitError.set('checkout.quoteMissing');
      this.refreshShipping();
      return of(undefined);
    }
    const payload: CheckoutPayload = {
      wallet_hold_public_id: this.cartStore.cart()?.wallet_hold_public_id ?? null,
      shipping_method_id: shippingMethodId,
      quoted_shipping_cost: this.selectedShipping()?.cost,
      quote_revision: revision,
      ...(signedIn &&
        this.quote()?.external_payment_due !== undefined && {
          quoted_external_payment_due: this.quote()?.external_payment_due,
        }),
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
      key: crypto.randomUUID(),
      payload: structuredClone(payload),
      amount: this.payable(),
      guestToken,
      invoiceId: null,
    };
    this.blockedGuestAttempt.set(null);
    this.pendingAttempt.set(attempt);
    this.persistAttempt();
    return this.send(attempt);
  }

  private send(attempt: CheckoutAttempt): Observable<CheckoutResult | undefined> {
    if (attempt.guestToken && this.tokens.readGuest()?.token !== attempt.guestToken) {
      this.blockedGuestAttempt.set(attempt);
      return of(undefined);
    }
    // A restored attempt persists only address references: rebuild the
    // addresses from the address book (or the restored typed address).
    const payload = this.replayPayload(attempt);
    if (!payload) {
      this.submitError.set('checkout.pickAddress');
      return of(undefined);
    }
    if (
      this.quoteBeforeChange()?.tenderChanged ||
      this.quoteBeforeChange()?.revision !== attempt.payload.quote_revision
    ) {
      this.changedQuote.set(null);
      this.flashQuoteReasons.set({});
    }
    this.sendingAttempt.set(attempt);
    this.submitError.set(null);
    return this.checkoutApi.checkout(payload, attempt.key, attempt.guestToken).pipe(
      filter(() => this.currentAttempt() === attempt),
      catchError((error: unknown) => {
        if (this.currentAttempt() !== attempt) return EMPTY;
        if (attempt.guestToken && error instanceof HttpErrorResponse && error.status === 404) {
          this.blockedGuestAttempt.set(attempt);
          return EMPTY;
        }
        return throwError(() => error);
      }),
      tap({
        next: (result) => {
          if (result) {
            this.pendingAttempt.set(null);
            writeStoredAttempt(null);
            this.resumedInvoiceId.set(null);
            this.lastPlacement.set({
              result,
              scope: attempt.scope,
              guestToken: attempt.guestToken,
            });
            this.cartStore.clear();
          }
        },
        error: (error: unknown) => {
          if (this.currentAttempt() !== attempt) return;
          this.purchaseAvailability.recordDenial(error, attempt.scope);
          if (
            error instanceof HttpErrorResponse &&
            error.status === 422 &&
            (error.error?.errors?.quote_revision || error.error?.errors?.external_payment_due)
          ) {
            this.agreed.set(false);
            this.changedQuote.set({
              scope: attempt.scope,
              revision: attempt.payload.quote_revision,
              amount: attempt.amount,
              tenderChanged: !!error.error.errors.external_payment_due,
            });
            this.flashQuoteReasons.set(error.error.errors.flash_sale ?? {});
          }
          // A payment failure may return 4xx after the invoice was committed.
          // Keep that key so a retry loads the invoice without placing another order.
          const committedInvoiceId = Number(
            error instanceof HttpErrorResponse ? error.error?.errors?.invoice_id : NaN,
          );
          if (Number.isSafeInteger(committedInvoiceId) && committedInvoiceId > 0) {
            this.attachInvoiceId(committedInvoiceId);
          } else if (
            error instanceof HttpErrorResponse &&
            error.status >= 400 &&
            error.status < 500 &&
            ![401, 403, 408, 429].includes(error.status)
          ) {
            this.pendingAttempt.set(null);
            writeStoredAttempt(null);
            this.resumedInvoiceId.set(null);
          }
        },
      }),
      finalize(() => {
        if (this.sendingAttempt() === attempt) this.sendingAttempt.set(null);
      }),
    );
  }

  /** After a placed order, go back to step 1 and keep the address book. */
  reset(): void {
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
    this.pendingAttempt.set(null);
    writeStoredAttempt(null);
    this.resumedInvoiceId.set(null);
    this.blockedGuestAttempt.set(null);
  }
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
