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
import { IconComponent } from '@shared/icons';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { InvoicePaymentActionComponent } from '../../../commerce-common/invoice-payment-action.component';
import { AccountStore } from '../../account.store';

@Component({
  selector: 'app-account-gift-card-purchase',
  imports: [RouterLink, TranslatePipe, DatePipe, MoneyPipe, SkeletonComponent, IconComponent, InvoicePaymentActionComponent],
  styleUrl: './gift-card-buy.component.scss',
  template: `
    <div class="crumbs">
      <a routerLink="/account/gift-cards">{{ 'account.giftCards' | translate }}</a> /
      <span>{{ 'giftPurchase.purchase' | translate }}</span>
    </div>
    <h1 class="display">{{ 'giftPurchase.purchase' | translate }}</h1>
    @if (loading() && !purchase()) {
      <app-skeleton kind="line" [count]="3" />
    } @else if (purchase(); as current) {
      <section class="co-sec">
        <dl class="summary">
          <div>
            <dt>{{ 'giftPurchase.offer' | translate }}</dt>
            <dd>{{ current.amount | money: (current.currency_code ?? '#' + current.currency_id) }}</dd>
          </div>
          @if (current.deliver_at) {
            <div>
              <dt>{{ 'giftPurchase.deliveryTime' | translate }}</dt>
              <dd>{{ current.deliver_at | date: 'medium' }}</dd>
            </div>
          }
        </dl>
        <p role="status">
          <span
            class="badge"
            [class.ok]="current.status === 'active'"
            [class.pending]="current.status === 'pending_payment' || current.status === 'refund_pending' || current.status === 'review'"
          >
            {{ ('giftPurchase.status.' + current.status) | translate }}
          </span>
        </p>
        @if (current.status === 'pending_payment') {
          <app-invoice-payment-action [invoiceId]="current.invoice_id" [allowedProviders]="onlineProviders" (completed)="load()" />
        }
        <div class="actions">
          <button type="button" class="btn ghost" [disabled]="loading()" (click)="load()">
            {{ 'account.refreshPayment' | translate }}
          </button>
        </div>
      </section>
    }
    @if (failed()) {
      <div class="notice">
        <p class="app-field-error" role="alert">
          <app-icon name="triangle-alert" /> {{ 'giftPurchase.loadFailed' | translate }}
        </p>
        <button type="button" class="btn ghost" (click)="load()">{{ 'walletOps.retry' | translate }}</button>
      </div>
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
