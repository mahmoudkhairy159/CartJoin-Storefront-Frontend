import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, finalize, forkJoin, lastValueFrom, map, of, switchMap, tap } from 'rxjs';

import { AccountApi } from '@core/api/account.api';
import { CartApi } from '@core/api/cart.api';
import { CheckoutApi } from '@core/api/checkout.api';
import { CartStore } from '@core/state/cart.store';
import { SessionStore } from '@core/auth/session.store';
import {
  CheckoutPayload,
  CheckoutResult,
  PaymentMethod,
  PaymentProvider,
  ShippingMethod,
} from '@domain/models/commerce.model';
import { CheckoutAddress, CustomerAddress } from '@domain/models/customer.model';
import { addMoney, percent } from '@domain/money';

export type CheckoutStep = 1 | 2 | 3 | 4;

export interface DeliveryDay {
  iso: string;
  date: Date;
}

/**
 * Accordion checkout state. Completed steps collapse into one-line summaries
 * (`step > n`), the active one expands, later ones are dimmed. Everything the
 * customer typed survives a failed submit — the store is root-scoped and only
 * `reset()` (after a placed order) clears it.
 *
 * `idempotencyKey` is minted once per attempt and reused on retry so a double
 * click or a flaky network can never produce two invoices.
 */
@Injectable({ providedIn: 'root' })
export class CheckoutStore {
  private readonly accountApi = inject(AccountApi);
  private readonly session = inject(SessionStore);
  /** In-flight address-book hydration; completeAddress awaits it. */
  private hydrating: Promise<void> | null = null;
  private readonly cartApi = inject(CartApi);
  private readonly checkoutApi = inject(CheckoutApi);
  private readonly cartStore = inject(CartStore);

  readonly step = signal<CheckoutStep>(1);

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
  readonly agreed = signal(true);
  readonly idempotencyKey = signal(crypto.randomUUID());
  readonly submitting = signal(false);
  readonly submitError = signal<string | null>(null);
  readonly lastResult = signal<CheckoutResult | null>(null);
  readonly contactEmail = signal('');

  readonly selectedAddress = computed(
    () => this.addresses().find((address) => address.id === this.selectedAddressId()) ?? null,
  );
  readonly shippingAddress = computed<CheckoutAddress | null>(() => {
    const saved = this.selectedAddress();
    return saved ? toCheckoutAddress(saved, this.session.customer()?.name, this.session.customer()?.phone) : this.newAddress();
  });
  readonly selectedShipping = computed(
    () => this.shippingMethods().find((method) => method.id === this.selectedShippingId()) ?? null,
  );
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
  readonly payable = computed(() =>
    addMoney(this.cartStore.cart()?.grand_total, this.selectedShipping()?.cost),
  );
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
          methods = this.session.isAuthenticated() ? methods : methods.filter((method) => method.provider === 'cod');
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
      const address = this.shippingAddress();
      if (!address) {
        return;
      }
      this.shippingLoading.set(true);
      this.cartApi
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
            this.shippingMethods.set(methods);
            const stillValid = methods.some((method) => method.id === this.selectedShippingId());
            if (!stillValid) {
              this.selectedShippingId.set(methods[0]?.id ?? null);
            }
          },
          error: () => this.shippingMethods.set([]),
        });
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

  goTo(step: CheckoutStep): void {
    this.step.set(step);
    this.submitError.set(null);
  }

  submit(): Observable<CheckoutResult | undefined> {
    const shipping = this.shippingAddress();
    const shippingMethodId = this.selectedShippingId();
    const payment = this.selectedPayment();
    if (!shipping || shippingMethodId === null || !payment) {
      throw new Error('checkout incomplete');
    }
    const payload: CheckoutPayload = {
      shipping_method_id: shippingMethodId,
      quoted_shipping_cost: this.selectedShipping()?.cost,
      payment_method: this.expressApplePay() && payment === 'paymob' ? 'paymob_apple_pay' : payment,
      shipping_address: shipping,
      billing_address: this.billingSame() ? shipping : (this.billingAddress() ?? shipping),
      email: this.contactEmail().trim() || undefined,
    };
    const day = this.selectedDay();
    if (day) {
      // TODO(backend): dedicated `preferred_delivery_date` field; carried in notes until then.
      payload.notes = `Preferred delivery day: ${day.iso}`;
    }
    this.submitting.set(true);
    this.submitError.set(null);
    return this.checkoutApi.checkout(payload, this.idempotencyKey()).pipe(
      tap((result) => {
        if (result) {
          this.lastResult.set(result);
          this.cartStore.clear();
        }
      }),
      finalize(() => this.submitting.set(false)),
    );
  }

  /** After a placed order: fresh key, back to step 1, keep the address book. */
  reset(): void {
    this.step.set(1);
    this.newAddress.set(null);
    this.shippingMethods.set([]);
    this.selectedShippingId.set(null);
    this.preferredDay.set(null);
    this.agreed.set(true);
    this.submitError.set(null);
    this.idempotencyKey.set(crypto.randomUUID());
  }
}

export function toCheckoutAddress(address: CustomerAddress, holderName?: string, holderPhone?: string | null): CheckoutAddress {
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
