import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';
import { OrdersApi } from '@core/api/orders.api';
import { Payment } from '@domain/models/commerce.model';

/** Visible only when the server explicitly permits local test actions. */
@Component({
  selector: 'app-test-payment',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="simulation" aria-live="polite">
      <strong>{{ 'testPayment.title' | translate }}</strong>
      <p>{{ 'testPayment.body' | translate }}</p>
      @if (!finished()) {
        <div class="actions">
          <button class="btn sm" type="button" [disabled]="busy()" (click)="simulate('succeeded')">{{ 'testPayment.success' | translate }}</button>
          <button class="btn sm ghost" type="button" [disabled]="busy()" (click)="simulate('failed')">{{ 'testPayment.decline' | translate }}</button>
        </div>
        @if (error()) { <p class="app-field-error" role="alert">{{ 'testPayment.retry' | translate }}</p> }
      } @else { <p>{{ ('testPayment.' + finished()) | translate }}</p> }
    </section>`,
  styles: `
    :host { display: block; }
    .simulation {
      border: 1px solid var(--hairline);
      background: var(--info-soft);
      color: var(--text);
      padding: var(--cj-space-5);
      margin-block: var(--cj-space-5);
      border-radius: var(--radius-md);
      text-align: start;
      max-width: 680px;
    }
    strong { color: var(--info); }
    p { margin-block: var(--cj-space-2) var(--cj-space-3); font-size: var(--cj-text-md); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--cj-space-2); }
  `,
})
export class TestPaymentComponent {
  private readonly api = inject(OrdersApi);
  private readonly destroyRef = inject(DestroyRef);
  readonly paymentId = input.required<number>();
  readonly completed = output<Payment>();
  readonly busy = signal(false);
  readonly error = signal(false);
  readonly finished = signal<'succeeded' | 'failed' | null>(null);
  private readonly events = new Map<string, string>();

  simulate(outcome: 'succeeded' | 'failed'): void {
    if (this.busy() || this.finished()) return;
    // Keep the event key after a network failure, including repeated clicks.
    const key = `${this.paymentId()}:${outcome}`;
    const eventId = this.events.get(key) ?? crypto.randomUUID();
    this.events.set(key, eventId);
    this.busy.set(true);
    this.error.set(false);
    this.api.simulatePayment(this.paymentId(), eventId, outcome)
      .pipe(finalize(() => this.busy.set(false)), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (payment) => {
          if (!payment) { this.error.set(true); return; }
          this.finished.set(outcome);
          this.completed.emit(payment);
        },
        error: () => this.error.set(true),
      });
  }
}
