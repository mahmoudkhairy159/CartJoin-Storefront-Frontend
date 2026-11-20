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
  switchMap,
  tap,
  throwError,
} from 'rxjs';

import { AccountApi } from '@core/api/account.api';
import { CartApi } from '@core/api/cart.api';
import { CheckoutApi } from '@core/api/checkout.api';
import { CartStore } from '@core/state/cart.store';
import { PurchaseAvailabilityStore } from '@core/state/purchase-availability.store';
import { SessionStore } from '@core/auth/session.store';
import { TokenStorage } from '@core/auth/token.storage';
import {
  CartFlashReason,
  CheckoutPayload,
  CheckoutResult,
  PaymentMethod,
  PaymentProvider,
  ShippingMethod,
} from '@domain/models/commerce.model';
import { CheckoutAddress, CustomerAddress } from '@domain/models/customer.model';
import { addMoney, compareMoney, percent } from '@domain/money';

export type CheckoutStep = 1 | 2 | 3 | 4;

export interface DeliveryDay {
  iso: string;
  date: Date;
}

interface CheckoutAttempt {
  scope: string;
  key: string;
  payload: CheckoutPayload;
  amount: string;
  guestToken?: string;
  /** Known once the server reports the invoice committed despite an error. */
  invoiceId?: number | null;
}

const ATTEMPT_STORAGE_KEY = 'noor.storefront.checkout-attempt';

/** What survives a refresh. The guest token itself is never written to storage. */
interface StoredCheckoutAttempt extends Omit<CheckoutAttempt, 'guestToken'> {
  step?: CheckoutStep;
  /** The attempt was placed under a guest credential (re-bound on restore). */
  guest?: boolean;
}

function toStoredAttempt(attempt: CheckoutAttempt, step: CheckoutStep): StoredCheckoutAttempt {
  const { guestToken, ...rest } = attempt;
  return { ...rest, guest: !!guestToken, step };
}

/** `sessionStorage` survives a page refresh mid-attempt but dies with the tab. */
function readStoredAttempt(): StoredCheckoutAttempt | null {
  try {
    const raw = sessionStorage.getItem(ATTEMPT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCheckoutAttempt;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.key !== 'string' ||
      typeof parsed.scope !== 'string' ||
      !parsed.payload ||
      typeof parsed.payload !== 'object'
    ) {
      return null;
    }
    // Never carry a credential forward, even from an older stored shape.
    delete (parsed as { guestToken?: unknown }).guestToken;
    return parsed;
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
  private readonly changedQuote = signal<{ scope: string; revision?: string; amount: string; tenderChanged?: boolean } | null>(null);
  private readonly refreshingChangedQuote = signal(false);
  readonly flashQuoteReasons = signal<Partial<Record<number, CartFlashReason>>>({});
  private readonly currentAttempt = computed(() => {
    const attempt = this.pendingAttempt();
    return attempt?.scope === this.purchaseAvailability.scope() ? attempt : null;
  });

  readonly step = signal<CheckoutStep>(1);
  /** Invoice id recovered from storage after a refresh mid-attempt. */
  readonly resumedInvoiceId = signal<number | null>(null);
  /** One quote refresh per revision while the server net figure is missing. */
  private payableRefreshedFor: string | null = null;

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
    return this.refreshingChangedQuote() ||
      (!!change && (!this.quote()?.revision || (!change.tenderChanged && this.quote()?.revision === change.revision)));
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
  readonly giftCardTotal = computed(() =>
    this.quote()?.gift_card_total ?? this.cartStore.cart()?.gift_card_total ??
      addMoney(...(this.cartStore.cart()?.gift_card_applications ?? []).map((card) => card.amount)),
  );
  /**
   * The amount the server will charge, quoted after tenders
   * (`external_payment_due`, or the older `payable_total`). Never computed
   * in the browser: when neither is sent the server's own totals
   * are shown (the quote refresh effect then re-requests the quote once so
   * the server can supply the net figure).
   */
  readonly payable = computed(() => {
    const quote = this.quote();
    const quoted = quote?.external_payment_due ?? (quote?.payable_total || undefined);
    if (quoted !== undefined) {
      return quoted;
    }
    return quote?.grand_total ?? this.cartStore.cart()?.grand_total ?? '0.00';
  });
  readonly payableQuoted = computed(() => {
    const quote = this.quote();
    if (!quote) return false;
    if (quote.external_payment_due !== undefined || quote.payable_total) return true;
    const basket = this.cartStore.cart();
    const hasTenders =
      !!basket?.wallet_applied ||
      (basket?.loyalty_redemption?.points ?? 0) > 0 ||
      !!basket?.gift_card_applications?.length;
    return !hasTenders;
  });
  readonly requiresExternalPayment = computed(() => compareMoney(this.payable(), '0.00') > 0);
  constructor() {
    // A refresh mid-attempt resumes the exact payload, key and step so the
    // shopper sees their order instead of an empty cart.
    const stored = readStoredAttempt();
    if (stored) {
      const { step, guest, ...rest } = stored;
      // The guest token is never persisted: a guest attempt is re-bound to the
      // stored guest credential, and dropped when there is none to bind to.
      const guestToken = guest ? this.tokens.readGuest()?.token : undefined;
      if (guest && !guestToken) {
        writeStoredAttempt(null);
      } else {
        this.pendingAttempt.set({ ...rest, guestToken });
        this.resumedInvoiceId.set(rest.invoiceId ?? null);
        if (step) {
          this.step.set(step);
        }
      }
    }

    // Ask the server once per revision for the net payable when it did not
    // send one and tenders are applied — the browser never does tender math.
    effect(() => {
      const quote = this.quote();
      if (!quote || this.step() < 3 || this.shippingLoading()) return;
      if (this.payableQuoted()) return;
      if (this.payableRefreshedFor === quote.revision) return;
      this.payableRefreshedFor = quote.revision;
      untracked(() => this.refreshShipping());
    });
  }

  /** Keep the persisted attempt in sync with the in-memory one. */
  private persistAttempt(): void {
    const attempt = this.pendingAttempt();
    writeStoredAttempt(attempt ? toStoredAttempt(attempt, this.step()) : null);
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
    const { country_id: countryId, state_id: stateId, city_id: cityId } = address;
    const withStreet = {
      ...address,
      address_line_1: address.address ?? address.address_line_1,
    };
    if (!countryId) {
      return of(withStreet);
    }
    return this.accountApi.countries().pipe(
      switchMap((countries) => {
        const hydrated = {
          ...withStreet,
          country: countries.find((c) => c.id === countryId) ?? null,
        };
        if (!stateId) {
          return of(hydrated);
        }
        return this.accountApi.states(countryId).pipe(
          switchMap((states) => {
            const withState = {
              ...hydrated,
              state: states.find((s) => s.id === stateId) ?? null,
            };
            if (!cityId) {
              return of(withState);
            }
            return this.accountApi.cities(stateId).pipe(
              map((cities) => ({
                ...withState,
                city: cities.find((c) => c.id === cityId) ?? null,
              })),
            );
          }),
        );
      }),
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
      ...(signedIn && this.quote()?.external_payment_due !== undefined && {
        quoted_external_payment_due: this.quote()?.external_payment_due,
      }),
      ...(payment && this.requiresExternalPayment() && {
        payment_method: this.expressApplePay() && payment === 'paymob' ? 'paymob_apple_pay' : payment,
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
    if (this.quoteBeforeChange()?.tenderChanged || this.quoteBeforeChange()?.revision !== attempt.payload.quote_revision) {
      this.changedQuote.set(null);
      this.flashQuoteReasons.set({});
    }
    this.sendingAttempt.set(attempt);
    this.submitError.set(null);
    return this.checkoutApi.checkout(attempt.payload, attempt.key, attempt.guestToken).pipe(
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
          if (error instanceof HttpErrorResponse && error.status === 422
              && (error.error?.errors?.quote_revision || error.error?.errors?.external_payment_due)) {
            this.agreed.set(false);
            this.changedQuote.set({
              scope: attempt.scope, revision: attempt.payload.quote_revision, amount: attempt.amount,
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
