import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, forkJoin } from 'rxjs';

import { AccountApi } from '@core/api/account.api';
import { CheckoutApi } from '@core/api/checkout.api';
import { MoneyApi } from '@core/api/money.api';
import { PaymentMethod } from '@domain/models/commerce.model';
import { CustomerAddress } from '@domain/models/customer.model';
import { GiftCardOffer, GiftCardPurchaseInput } from '@domain/models/money-loyalty.model';
import { SkeletonComponent } from '@shared/components';
import { IconComponent } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { AccountStore } from '../../account.store';

@Component({
  selector: 'app-account-gift-card-buy',
  imports: [RouterLink, TranslatePipe, ReactiveFormsModule, MoneyPipe, SkeletonComponent, IconComponent],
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

  readonly form = inject(NonNullableFormBuilder).group({
    offer: ['', Validators.required],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    name: ['', Validators.maxLength(120)],
    message: ['', Validators.maxLength(500)],
    deliverAt: [''],
    billing: ['', Validators.required],
  });
  readonly offers = signal<GiftCardOffer[]>([]);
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
        this.form.reset();
        this.attempt = undefined;
        this.addresses.set([]);
        this.error.set(null);
        if (scope) this.load();
      });
    });
  }

  load(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.loadFailed.set(false);
    this.account.request(forkJoin({
      offers: this.money.giftCardOffers(),
      addresses: this.accountApi.addresses(),
      payments: this.checkout.paymentMethods(),
    })).pipe(
      finalize(() => this.loading.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: ({ offers, addresses, payments }) => {
        this.offers.set(offers);
        this.addresses.set(addresses);
        this.method.set(payments.find((entry) => entry.provider === 'paymob') ?? null);
        if (!offers.some((offer) => offer.public_id === this.form.controls.offer.value)) {
          this.form.controls.offer.setValue(offers[0]?.public_id ?? '');
        }
        if (!addresses.some((address) => String(address.id) === this.form.controls.billing.value)) {
          const address = addresses.find((entry) => entry.is_default_billing) ?? addresses[0];
          this.form.controls.billing.setValue(address ? String(address.id) : '');
        }
      },
      error: () => this.loadFailed.set(true),
    });
  }

  submit(): void {
    if (this.form.invalid || this.saving() || !this.method()) {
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
