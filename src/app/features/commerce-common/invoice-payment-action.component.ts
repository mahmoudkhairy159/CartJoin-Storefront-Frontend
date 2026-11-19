import { DOCUMENT, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { CheckoutApi } from '@core/api/checkout.api';
import { OrdersApi } from '@core/api/orders.api';
import { SessionStore } from '@core/auth/session.store';
import { InvoicePaymentAction, Payment, PaymentMethod } from '@domain/models/commerce.model';
import { TestPaymentComponent } from './test-payment.component';

@Component({
  selector: 'app-invoice-payment-action',
  imports: [RouterLink, TranslatePipe, DatePipe, TestPaymentComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (failed()) {
      <p role="alert">{{ 'account.invoicePaymentFailed' | translate }}</p>
      <button type="button" class="btn sm ghost" (click)="refresh()">{{ 'account.refreshPayment' | translate }}</button>
    } @else if (action(); as current) {
      @if (testPaymentId(); as paymentId) {
        <app-test-payment [paymentId]="paymentId" (completed)="paymentSimulated($event)" />
      } @else if (canContinue()) {
        @if (needsMethod()) {
          <label for="invoice-payment-provider">{{ 'checkout.payment' | translate }}</label>
          <select id="invoice-payment-provider" [value]="method()" (change)="pickMethod($event)">
            <option value="">{{ 'account.selectPaymentMethod' | translate }}</option>
            @for (option of methods(); track option.provider) {
              <option [value]="option.provider">{{ option.label }}</option>
            }
          </select>
        }
        <button type="button" class="btn sm accent" (click)="resume()" [disabled]="busy() || (needsMethod() && !method())">
          {{ 'account.resumePayment' | translate }}
        </button>
      } @else if (current.state === 'reconciling' || current.state === 'awaiting_confirmation') {
        <p role="status">{{ (current.state === 'reconciling' ? 'account.paymentReconciling' : 'account.paymentAwaitingConfirmation') | translate }}</p>
      }
      @if (current.proof_required) {
        @if (current.proof_expires_at; as deadline) {
          <p>{{ 'checkout.proofDeadline' | translate: { deadline: (deadline | date: 'medium') } }}</p>
        }
        <a class="btn sm ghost" routerLink="/account/payments">{{ 'account.uploadProof' | translate }}</a>
      } @else if (current.state === 'reconciling' || current.state === 'awaiting_confirmation') {
        <button type="button" class="btn sm ghost" (click)="refresh()">{{ 'account.refreshPayment' | translate }}</button>
      }
    }
  `,
  styles: `
    :host { display: block; margin-block: 12px; }
    :host(:empty) { display: none; }
    label, select { margin-inline-end: 8px; }
    button, a { margin-block: 4px; }
  `,
})
export class InvoicePaymentActionComponent {
  private readonly orders = inject(OrdersApi);
  private readonly checkout = inject(CheckoutApi);
  private readonly session = inject(SessionStore);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reload = signal(0);

  readonly invoiceId = input.required<number>();
  readonly completed = output<Payment>();
  readonly action = signal<InvoicePaymentAction | null>(null);
  readonly busy = signal(false);
  readonly failed = signal(false);
  readonly methods = signal<PaymentMethod[]>([]);
  readonly method = signal('');

  readonly testPaymentId = computed(() => {
    const action = this.action();
    return action?.test_actions_available ? action.payment_id : null;
  });
  readonly canContinue = computed(() => {
    const state = this.action()?.state;
    return state === 'ready' || (state === 'requires_action' && !this.action()?.proof_required);
  });
  readonly needsMethod = computed(() => this.action()?.state === 'ready' && !this.action()?.provider);

  constructor() {
    effect((onCleanup) => {
      const id = this.invoiceId();
      const generation = this.session.generation();
      this.reload();
      this.action.set(null);
      this.failed.set(false);
      this.method.set('');
      this.methods.set([]);
      if (!this.session.isAuthenticated()) return;

      const request = this.orders.invoicePaymentAction(id).subscribe({
        next: (action) => {
          if (generation === this.session.generation()) {
            this.action.set(action ?? null);
            this.failed.set(!action);
          }
        },
        error: () => {
          if (generation === this.session.generation()) this.failed.set(true);
        },
      });
      onCleanup(() => request.unsubscribe());
    });

    effect((onCleanup) => {
      if (!this.needsMethod()) return;
      const request = this.checkout.paymentMethods().subscribe({
        next: (methods) => this.methods.set(methods),
        error: () => this.failed.set(true),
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
    const id = this.invoiceId();
    const generation = this.session.generation();
    this.busy.set(true);

    this.orders.resumeInvoicePayment(id, this.method() || undefined).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.busy.set(false)),
    ).subscribe({
      next: (action) => {
        if (generation !== this.session.generation() || id !== this.invoiceId()) return;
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
        }
      },
      error: () => {
        if (generation === this.session.generation() && id === this.invoiceId()) this.failed.set(true);
      },
    });
  }
}
