import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { MoneyApi } from '@core/api/money.api';
import { PaymentProvider } from '@domain/models/commerce.model';
import { GiftCardPurchase } from '@domain/models/money-loyalty.model';
import { SkeletonComponent } from '@shared/components';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { InvoicePaymentActionComponent } from '../../../commerce-common/invoice-payment-action.component';
import { AccountStore } from '../../account.store';

@Component({
  selector: 'app-account-gift-card-purchase',
  imports: [RouterLink, TranslatePipe, DatePipe, MoneyPipe, SkeletonComponent, InvoicePaymentActionComponent],
  styleUrl: './gift-card-buy.component.scss',
  template: `
    <a routerLink="/account/gift-cards">{{ 'account.giftCards' | translate }}</a>
    <h1 class="display">{{ 'giftPurchase.purchase' | translate }}</h1>
    @if (loading() && !purchase()) {
      <app-skeleton kind="line" [count]="3" />
    } @else if (purchase(); as current) {
      <section class="co-sec">
        <p role="status">{{ ('giftPurchase.status.' + current.status) | translate }}</p>
        <p>{{ current.amount | money: (current.currency_code ?? '#' + current.currency_id) }}</p>
        @if (current.deliver_at) {
          <p>{{ 'giftPurchase.deliveryTime' | translate }} · {{ current.deliver_at | date: 'medium' }}</p>
        }
        @if (current.status === 'pending_payment') {
          <app-invoice-payment-action [invoiceId]="current.invoice_id" [allowedProviders]="onlineProviders" (completed)="load()" />
        }
        <button type="button" class="btn" [disabled]="loading()" (click)="load()">{{ 'account.refreshPayment' | translate }}</button>
      </section>
    }
    @if (failed()) {
      <p role="alert">{{ 'giftPurchase.loadFailed' | translate }}</p>
      <button type="button" class="btn" (click)="load()">{{ 'walletOps.retry' | translate }}</button>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GiftCardPurchaseComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly money = inject(MoneyApi);
  private readonly account = inject(AccountStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly purchase = signal<GiftCardPurchase | null>(null);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly onlineProviders: readonly PaymentProvider[] = ['paymob'];

  constructor() {
    effect(() => {
      const scope = this.account.scope();
      untracked(() => {
        this.purchase.set(null);
        if (scope) this.load();
      });
    });
  }

  load(): void {
    const id = this.route.snapshot.paramMap.get('publicId');
    if (!id || this.loading()) return;

    this.loading.set(true);
    this.failed.set(false);
    this.account.request(this.money.giftCardPurchase(id)).pipe(
      finalize(() => this.loading.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: (result) => {
        this.purchase.set(result ?? null);
        this.failed.set(!result);
      },
      error: () => this.failed.set(true),
    });
  }
}
