import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { ApiClient } from '@core/api/api-client.service';
import { CheckoutApi, placedInvoiceId } from '@core/api/checkout.api';
import { CheckoutQuote, CheckoutResult, PaymentMethod, PaymentProvider, ShippingMethod } from '@domain/models/commerce.model';
import { SkeletonComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { AccountStore } from '../../account/account.store';
import { AddressFormComponent, createAddressForm } from '../../commerce-common/address-form/address-form.component';
import { touchAll } from '../../commerce-common/form.utils';

interface OrderDraft {
  id: string;
  status: 'open' | 'placed' | 'expired' | 'revoked';
  expires_at: string;
  invoice_id: number | null;
  currency: string;
  items: { variant_id: number; quantity: number; product_name: string; variant_name: string | null }[];
}

interface DraftQuote {
  shipping_options: ShippingMethod[];
  quote: CheckoutQuote | null;
}

@Component({
  selector: 'app-order-draft',
  imports: [AddressFormComponent, DatePipe, MoneyPipe, RouterLink, SkeletonComponent, TranslatePipe],
  templateUrl: './order-draft.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .draft { max-inline-size: 780px; margin-inline: auto; padding-block: var(--cj-space-8) var(--cj-space-16); }
    h1 { font-size: var(--cj-text-4xl); margin-block-end: var(--cj-space-2); }
    section {
      display: grid;
      gap: var(--cj-space-4);
      margin-block: var(--cj-space-4);
      background: var(--surface);
      border: 1px solid var(--hairline);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-1);
      padding: var(--cj-space-6);
    }
    h2 { font-size: var(--cj-text-lg); font-weight: 600; margin: 0; }
    ul { list-style: none; padding: 0; margin: 0; }
    li, .total {
      display: flex;
      justify-content: space-between;
      gap: var(--cj-space-4);
      padding-block: var(--cj-space-3);
      border-block-end: 1px solid var(--hairline);
    }
    .total { border: 0; font-size: var(--cj-text-lg); color: var(--ink); }
    .amt { font-variant-numeric: tabular-nums; }
    section > .btn { justify-self: start; }
  `,
})
export class OrderDraftComponent {
  private readonly api = inject(ApiClient);
  private readonly checkout = inject(CheckoutApi);
  private readonly account = inject(AccountStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly addressForm = viewChild(AddressFormComponent);
  private readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  private revision = 0;

  readonly form = createAddressForm(inject(NonNullableFormBuilder));
  readonly draft = signal<OrderDraft | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly placing = signal(false);
  readonly problem = signal<string | null>(null);
  readonly shippingOptions = signal<ShippingMethod[]>([]);
  readonly shippingId = signal<number | null>(null);
  readonly paymentMethods = signal<PaymentMethod[]>([]);
  readonly payment = signal<PaymentProvider | null>(null);
  readonly quote = signal<CheckoutQuote | null>(null);

  constructor() {
    this.account.request(this.api.get<OrderDraft>(`order-drafts/${this.id}`))
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false)))
      .subscribe({
        next: (draft) => {
          this.draft.set(draft ?? null);
          if (draft?.status === 'open') this.loadPaymentMethods();
        },
        error: () => this.problem.set('orderDraft.unavailable'),
      });
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.revision++;
      this.busy.set(false);
      this.quote.set(null);
      this.shippingOptions.set([]);
      this.shippingId.set(null);
      this.problem.set(null);
    });
  }

  getDeliveryOptions(): void {
    this.shippingId.set(null);
    this.shippingOptions.set([]);
    this.getQuote(null);
  }

  selectShipping(event: Event): void {
    const id = Number((event.target as HTMLSelectElement).value);
    this.shippingId.set(id || null);
    this.getQuote(id || null);
  }

  selectPayment(event: Event): void {
    const provider = (event.target as HTMLSelectElement).value;
    this.payment.set(this.paymentMethods().find((method) => method.provider === provider)?.provider ?? null);
  }

  confirm(): void {
    const quote = this.quote();
    const method = this.shippingOptions().find((option) => option.id === this.shippingId());
    const payment = this.payment();
    const address = this.addressForm()?.toCheckoutAddress();
    if (!quote || !method || !payment || !address || this.form.invalid || this.busy() || this.placing()) return;

    this.problem.set(null);
    this.placing.set(true);
    this.account.request(this.api.post<CheckoutResult>(`order-drafts/${this.id}/confirm`, {
      shipping_address: address,
      shipping_method_id: method.id,
      quoted_shipping_cost: method.cost,
      quote_revision: quote.revision,
      payment_method: payment,
    })).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.placing.set(false)))
      .subscribe({
        next: (result) => {
          if (result?.invoice?.id) this.openInvoice(result.invoice.id);
          else this.problem.set('orderDraft.confirmFailed');
        },
        error: (error: unknown) => {
          const invoice = placedInvoiceId(error);
          if (invoice !== null) {
            this.openInvoice(invoice);
            return;
          }
          const fields = (error as { error?: { errors?: Record<string, unknown> } })?.error?.errors;
          if (fields?.['quote_revision']) {
            this.getQuote(method.id, 'orderDraft.quoteChanged');
          } else if (fields?.['shipping_method_id']) {
            this.shippingId.set(null);
            this.getQuote(null, 'orderDraft.quoteChanged');
          } else {
            this.problem.set('orderDraft.confirmFailed');
          }
        },
      });
  }

  private getQuote(method: number | null, message: string | null = null): void {
    const address = this.addressForm()?.toCheckoutAddress();
    if (!address || this.form.invalid || !address.city) {
      touchAll(this.form);
      this.problem.set('orderDraft.addressRequired');
      return;
    }
    const revision = ++this.revision;
    this.busy.set(true);
    this.quote.set(null);
    this.problem.set(message);
    this.account.request(this.api.post<DraftQuote>(`order-drafts/${this.id}/quote`, {
      shipping_address: address,
      ...(method !== null ? { shipping_method_id: method } : {}),
    })).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => {
      if (revision === this.revision) this.busy.set(false);
    })).subscribe({
      next: (result) => {
        if (revision !== this.revision) return;
        this.shippingOptions.set(result?.shipping_options ?? []);
        this.quote.set(result?.quote ?? null);
        if (!this.shippingOptions().length) this.problem.set('checkout.noShipping');
      },
      error: () => {
        if (revision === this.revision) this.problem.set('orderDraft.quoteFailed');
      },
    });
  }

  private loadPaymentMethods(): void {
    this.account.request(this.checkout.paymentMethods()).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (methods) => this.paymentMethods.set(methods),
        error: () => this.problem.set('account.invoicePaymentFailed'),
      });
  }

  private openInvoice(id: number): void {
    void this.router.navigate(['/checkout/confirm', id]);
  }
}
