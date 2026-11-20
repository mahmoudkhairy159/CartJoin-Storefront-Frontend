import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, finalize, forkJoin } from 'rxjs';
import { offsetPageParams } from '@cartjoin/dashboard-core/pagination';

import { AccountApi } from '@core/api/account.api';
import { CheckoutApi } from '@core/api/checkout.api';
import { MoneyApi } from '@core/api/money.api';
import { Paginated, Pagination } from '@core/models/paginated.model';
import { PaymentMethod } from '@domain/models/commerce.model';
import { CustomerAddress } from '@domain/models/customer.model';
import { GiftCardOffer, GiftCardPurchaseInput } from '@domain/models/money-loyalty.model';
import { SkeletonComponent } from '@shared/components';
import { PageNavComponent } from '@shared/components/page-nav/page-nav.component';
import { IconComponent } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { AccountStore } from '../../account.store';

@Component({
  selector: 'app-account-gift-card-buy',
  imports: [RouterLink, TranslatePipe, ReactiveFormsModule, MoneyPipe, SkeletonComponent, PageNavComponent, IconComponent],
  templateUrl: './gift-card-buy.component.html',
  styleUrl: './gift-card-buy.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GiftCardBuyComponent {
  private readonly account = inject(AccountStore);
  private readonly accountApi = inject(AccountApi);
  private readonly checkout = inject(CheckoutApi);
  private readonly money = inject(MoneyApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private attempt?: { fingerprint: string; key: string };
  private request?: Subscription;
  private requestedPage = 1;

  readonly form = inject(NonNullableFormBuilder).group({
    offer: ['', Validators.required],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    name: ['', Validators.maxLength(120)],
    message: ['', Validators.maxLength(500)],
    deliverAt: [''],
    billing: ['', Validators.required],
  });
  readonly offers = signal<GiftCardOffer[]>([]);
  readonly pagination = signal<Pagination | null>(null);
  readonly addresses = signal<CustomerAddress[]>([]);
  readonly method = signal<PaymentMethod | null>(null);
  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly saving = signal(false);
  readonly error = signal<{ text: string; translate: boolean } | null>(null);

  constructor() {
    effect(() => {
      const scope = this.account.scope();
      untracked(() => {
        this.request?.unsubscribe();
        this.form.reset();
        this.attempt = undefined;
        this.offers.set([]);
        this.pagination.set(null);
        this.addresses.set([]);
        this.method.set(null);
        this.loadFailed.set(false);
        this.error.set(null);
        if (scope) this.load(1);
      });
    });
  }

  load(page = this.requestedPage): void {
    if (this.loading()) return;
    this.requestedPage = page;
    this.loading.set(true);
    this.loadFailed.set(false);

    const offersRequest = this.money.giftCardOffers(offsetPageParams(page));
    if (this.pagination()) {
      this.request = this.account.request(offersRequest).pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe({
        next: (offers) => this.applyOfferPage(offers),
        error: () => this.loadFailed.set(true),
      });
      return;
    }

    this.request = this.account.request(forkJoin({
      offers: offersRequest,
      addresses: this.accountApi.addresses(),
      payments: this.checkout.paymentMethods(),
    })).pipe(
      finalize(() => this.loading.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: ({ offers, addresses, payments }) => {
        this.applyOfferPage(offers);
        this.addresses.set(addresses);
        this.method.set(payments.find((entry) => entry.provider === 'paymob') ?? null);
        if (!addresses.some((address) => String(address.id) === this.form.controls.billing.value)) {
          const address = addresses.find((entry) => entry.is_default_billing) ?? addresses[0];
          this.form.controls.billing.setValue(address ? String(address.id) : '');
        }
      },
      error: () => this.loadFailed.set(true),
    });
  }

  private applyOfferPage({ items, pagination }: Paginated<GiftCardOffer>): void {
    this.offers.set(items);
    this.pagination.set(pagination);
    if (!items.some((offer) => offer.public_id === this.form.controls.offer.value)) {
      this.form.controls.offer.setValue(items[0]?.public_id ?? '');
    }
  }

  submit(): void {
    if (this.form.invalid || this.loading() || this.saving() || !this.method()) {
      this.form.markAllAsTouched();
      return;
    }
    this.error.set(null);
    const value = this.form.getRawValue();
    const date = value.deliverAt ? new Date(value.deliverAt) : null;
    if (date && !(date.getTime() > Date.now())) {
      this.error.set({ text: 'giftPurchase.futureDelivery', translate: true });
      return;
    }
    const payload: Omit<GiftCardPurchaseInput, 'idempotency_key'> = {
      offer_id: value.offer,
      recipient_email: value.email.trim(),
      recipient_name: value.name.trim() || undefined,
      gift_message: value.message.trim() || undefined,
      deliver_at: date?.toISOString(),
      billing_address_id: Number(value.billing),
      payment_method: 'paymob',
    };
    const fingerprint = JSON.stringify(payload);
    if (this.attempt?.fingerprint !== fingerprint) {
      this.attempt = { fingerprint, key: crypto.randomUUID() };
    }
    this.saving.set(true);
    this.account.request(this.money.purchaseGiftCard({ ...payload, idempotency_key: this.attempt.key })).pipe(
      finalize(() => this.saving.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: (purchase) => {
        if (purchase) {
          void this.router.navigate(['/account/gift-cards/purchases', purchase.public_id]);
        } else {
          this.error.set({ text: 'giftPurchase.startFailed', translate: true });
        }
      },
      error: (failure: unknown) => {
        const message = (failure as { error?: { message?: string } } | null)?.error?.message;
        this.error.set({ text: message || 'giftPurchase.startFailed', translate: !message });
      },
    });
  }
}
