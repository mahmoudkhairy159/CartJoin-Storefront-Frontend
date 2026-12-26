import { DOCUMENT, DatePipe, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { CheckoutApi } from '@core/api/checkout.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { TenantService } from '@core/tenant/tenant.service';
import {
  InvoicePaymentAction,
  Payment,
  PaymentMethod,
  PaymentProvider,
} from '@domain/models/commerce.model';
import { runPaymentPolling } from './payment-polling';
import { TestPaymentComponent } from './test-payment.component';

@Component({
  selector: 'app-invoice-payment-action',
  imports: [RouterLink, TranslatePipe, DatePipe, TestPaymentComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (failed()) {
      <p class="app-field-error" role="alert">{{ 'account.invoicePaymentFailed' | translate }}</p>
      <button type="button" class="btn sm ghost" (click)="refresh()">
        {{ 'account.refreshPayment' | translate }}
      </button>
    } @else if (action(); as current) {
      @if (testPaymentId(); as paymentId) {
        <app-test-payment [paymentId]="paymentId" (completed)="paymentSimulated($event)" />
      } @else if (canContinue()) {
        @if (needsMethod()) {
          <div class="field">
            <label [for]="'invoice-payment-provider-' + invoiceId()">
              {{ 'checkout.payment' | translate }}
            </label>
            <select
              [id]="'invoice-payment-provider-' + invoiceId()"
              [value]="method()"
              (change)="pickMethod($event)"
            >
              <option value="">{{ 'account.selectPaymentMethod' | translate }}</option>
              @for (option of methods(); track option.provider) {
                <option [value]="option.provider">{{ option.label }}</option>
              }
            </select>
          </div>
        }
        <button
          type="button"
          class="btn sm"
          (click)="resume()"
          [disabled]="busy() || (needsMethod() && !method())"
        >
          {{ (retry() ? 'checkout.paymentReturn.retryPayment' : 'account.resumePayment') | translate }}
        </button>
      } @else if (
        current.reason_code === 'wallet-authorization-unavailable' && current.state === 'closed'
      ) {
        <p role="status">{{ 'walletOps.authorizationClosed' | translate }}</p>
        <a routerLink="/cart" class="btn sm ghost">{{ 'nav.cart' | translate }}</a>
      } @else if (
        current.reason_code === 'wallet-authorization-unavailable' &&
        current.state === 'reconciling'
      ) {
        <p role="status">{{ 'walletOps.authorizationReconciling' | translate }}</p>
      } @else if (current.state === 'reconciling' && current.reason_code === 'payment-review') {
        <p role="status">{{ 'checkoutRecovery.review' | translate }}</p>
      } @else if (current.state === 'reconciling' || current.state === 'awaiting_confirmation') {
        <p role="status">
          {{
            (current.state === 'reconciling'
              ? 'account.paymentReconciling'
              : 'account.paymentAwaitingConfirmation'
            ) | translate
          }}
        </p>
      }
      @if (proofPaymentId(); as paymentId) {
        @if (current.proof_expires_at; as deadline) {
          <p>
            {{ 'checkout.proofDeadline' | translate: { deadline: (deadline | date: 'medium') } }}
          </p>
        }
        <a
          class="btn sm ghost"
          routerLink="/account/payments"
          [queryParams]="{ invoiceId: invoiceId(), paymentId }"
        >
          {{ 'account.uploadProof' | translate }}
        </a>
      } @else if (current.state === 'reconciling' || current.state === 'awaiting_confirmation') {
        <button type="button" class="btn sm ghost" (click)="refresh()">
          {{ 'account.refreshPayment' | translate }}
        </button>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      gap: var(--cj-space-2) var(--cj-space-3);
      margin-block: var(--cj-space-3);
    }
    :host(:empty) {
      display: none;
    }
    p {
      flex-basis: 100%;
      margin: 0;
    }
    .field {
      min-width: min(240px, 100%);
    }
  `,
})
export class InvoicePaymentActionComponent {
  private readonly orders = inject(OrdersApi);
  private readonly checkout = inject(CheckoutApi);
  private readonly session = inject(SessionStore);
  private readonly tenant = inject(TenantService);
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly destroyRef = inject(DestroyRef);
  private readonly reload = signal(0);
  private reading = false;

  readonly invoiceId = input.required<number>();
  readonly retry = input(false);
  readonly allowedProviders = input<readonly PaymentProvider[] | null>(null);
  readonly completed = output<Payment>();
  readonly resumed = output<void>();
  private readonly scope = computed(() =>
    this.session.isAuthenticated()
      ? {
          invoiceId: this.invoiceId(),
          generation: this.session.generation(),
          tenantId: this.tenant.tenantId(),
        }
      : null,
  );
  readonly action = linkedSignal({
    source: this.scope,
    computation: (): InvoicePaymentAction | null => null,
  });
  private readonly pollingScope = computed(() => {
    const action = this.action();
    const pending =
      (action?.state === 'reconciling' && action.reason_code !== 'payment-review') ||
      action?.state === 'awaiting_confirmation';
    return pending ? this.scope() : null;
  });
  readonly busy = linkedSignal({ source: this.scope, computation: () => false });
  readonly failed = linkedSignal({ source: this.scope, computation: () => false });
  readonly methods = signal<PaymentMethod[]>([]);
  readonly method = signal('');

  readonly testPaymentId = computed(() => {
    const action = this.action();
    return action?.state === 'requires_action' && action.test_actions_available
      ? action.payment_id
      : null;
  });
  readonly proofPaymentId = computed(() => {
    const action = this.action();
    return action?.state === 'awaiting_confirmation' &&
      action.provider === 'bank_transfer' &&
      action.proof_required &&
      action.payment_id &&
      (!action.proof_expires_at || Date.parse(action.proof_expires_at) > Date.now())
      ? action.payment_id
      : null;
  });
  readonly canContinue = computed(() => {
    const state = this.action()?.state;
    return state === 'ready' || (state === 'requires_action' && !this.action()?.proof_required);
  });
  readonly needsMethod = computed(
    () => this.action()?.state === 'ready' && !this.action()?.provider,
  );

  constructor() {
    effect((onCleanup) => {
      const scope = this.scope();
      this.reload();
      // Keep a pending status across transient errors while polling the same invoice.
      // Only scope and explicit refreshes should start a new read.
      const previousState = untracked(this.action)?.state;
      const wasPending = previousState === 'reconciling' || previousState === 'awaiting_confirmation';
      if (!wasPending) this.action.set(null);
      this.method.set('');
      this.methods.set([]);
      if (!scope) return;

      this.reading = true;
      const request = untracked(() =>
        this.orders
          .invoicePaymentAction(scope.invoiceId)
          .pipe(finalize(() => (this.reading = false)))
          .subscribe({
            next: (action) => {
              if (scope !== this.scope()) return;
              this.action.set(action ?? null);
              this.failed.set(!action);
            },
            error: () => {
              if (scope === this.scope()) this.failed.set(true);
            },
          }),
      );
      onCleanup(() => request.unsubscribe());
    });

    // Keep a single backoff window for the pending invoice, regardless of
    // whether the action first came from a status read or a payment resume.
    effect((onCleanup) => {
      const scope = this.pollingScope();
      if (!this.browser || !scope) return;
      onCleanup(
        runPaymentPolling({
          tick: () => {
            if (!this.reading) this.refresh();
          },
          isDone: () => scope !== this.pollingScope(),
        }),
      );
    });

    effect((onCleanup) => {
      const scope = this.scope();
      if (!scope || !this.needsMethod()) return;
      const request = this.checkout.paymentMethods().subscribe({
        next: (methods) => {
          if (scope === this.scope()) {
            const allowed = this.allowedProviders();
            this.methods.set(allowed ? methods.filter((method) => allowed.includes(method.provider)) : methods);
          }
        },
        error: () => {
          if (scope === this.scope()) this.failed.set(true);
        },
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  refresh(): void {
    this.reload.update((value) => value + 1);
  }

  paymentSimulated(payment: Payment): void {
    this.refresh();
    this.completed.emit(payment);
  }

  pickMethod(event: Event): void {
    this.method.set((event.target as HTMLSelectElement).value);
  }

  resume(): void {
    if (this.busy() || !this.canContinue() || (this.needsMethod() && !this.method())) return;
    const scope = this.scope();
    if (!scope) return;
    this.busy.set(true);

    this.orders
      .resumeInvoicePayment(scope.invoiceId, this.method() || undefined)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (scope === this.scope()) this.busy.set(false);
        }),
      )
      .subscribe({
        next: (action) => {
          if (scope !== this.scope()) return;
          this.action.set(action ?? null);
          this.failed.set(!action);
          if (action?.state === 'requires_action' && action.redirect_url) {
            try {
              const redirect = new URL(action.redirect_url);
              if (redirect.protocol !== 'https:') throw new Error('Expected a secure gateway URL.');
              this.document.defaultView?.location.assign(redirect.href);
            } catch {
              this.failed.set(true);
            }
          } else if (action && action.state !== 'requires_action' && !action.proof_required) {
            this.resumed.emit();
          }
        },
        error: () => {
          if (scope === this.scope()) this.failed.set(true);
        },
      });
  }
}
