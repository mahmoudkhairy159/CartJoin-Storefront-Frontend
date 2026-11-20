import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DestroyRef } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';
import { ApiClient } from '@core/api/api-client.service';

interface TrackingSummary {
  order_number: string;
  status: string;
  shipments: { status: string; updated_at: string }[];
}

@Component({
  selector: 'app-guest-tracking',
  imports: [ReactiveFormsModule, TranslatePipe],
  template: `
    <div class="wrap gt">
      <h1 class="display">{{ 'guestTracking.title' | translate }}</h1>
      @if (summary(); as order) {
        <section class="card result">
          <h2 class="ref">{{ order.order_number }}</h2>
          <p>{{ order.status }}</p>
          <ul>@for (parcel of order.shipments; track $index) { <li>{{ parcel.status }}</li> }</ul>
        </section>
      } @else {
        <form class="card" [formGroup]="form" (ngSubmit)="submit()">
          <div class="field">
            <label for="gt-order">{{ 'guestTracking.order' | translate }}</label>
            <input id="gt-order" class="ref" dir="ltr" formControlName="order_number" maxlength="100" required />
          </div>
          <div class="field">
            <label for="gt-phone">{{ 'guestTracking.phone' | translate }}</label>
            <input id="gt-phone" type="tel" dir="ltr" autocomplete="tel" formControlName="phone" maxlength="32" required />
          </div>
          @if (requested()) {
            <p role="status">{{ 'guestTracking.sent' | translate }}</p>
            <div class="field">
              <label for="gt-code">{{ 'guestTracking.code' | translate }}</label>
              <input id="gt-code" dir="ltr" formControlName="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required />
            </div>
          }
          @if (error()) { <p class="app-field-error" role="alert">{{ 'guestTracking.error' | translate }}</p> }
          <div class="actions">
            <button class="btn" type="submit" [disabled]="busy() || form.invalid">{{ (requested() ? 'guestTracking.show' : 'guestTracking.send') | translate }}</button>
            @if (requested()) { <button class="btn ghost" type="button" (click)="reset()" [disabled]="busy()">{{ 'guestTracking.change' | translate }}</button> }
          </div>
        </form>
      }
    </div>`,
  styles: `
    :host { display: block; }
    .gt { padding-block: var(--cj-space-12) var(--cj-space-20); min-height: 55vh; }
    h1 { font-size: clamp(var(--cj-text-4xl), 5vw, var(--cj-text-5xl)); margin-block-end: var(--cj-space-6); }
    form, .result { display: grid; gap: var(--cj-space-4); max-width: 28rem; padding: var(--cj-space-6); }
    .ref { font-family: var(--font-mono); }
    .result h2 { font-size: var(--cj-text-xl); margin: 0; }
    p { margin: 0; }
    .actions { display: flex; flex-wrap: wrap; gap: var(--cj-space-2); }
  `,
})
export class GuestTrackingComponent {
  private readonly api = inject(ApiClient);
  private readonly destroyRef = inject(DestroyRef);
  readonly form = inject(FormBuilder).nonNullable.group({
    order_number: [inject(ActivatedRoute).snapshot.paramMap.get('orderNo') ?? '', Validators.required],
    phone: ['', Validators.required],
    code: [''],
  });
  readonly busy = signal(false);
  readonly requested = signal(false);
  readonly error = signal(false);
  readonly summary = signal<TrackingSummary | null>(null);

  reset(): void {
    this.requested.set(false);
    this.error.set(false);
    this.form.controls.order_number.enable();
    this.form.controls.phone.enable();
    this.form.controls.code.clearValidators();
    this.form.controls.code.reset();
  }

  submit(): void {
    if (this.busy() || this.form.invalid) return;
    this.busy.set(true);
    this.error.set(false);
    const { order_number, phone, code } = this.form.getRawValue();
    const verify = this.requested();
    this.api.post<TrackingSummary>(verify ? 'guest/tracking' : 'guest/tracking/request',
      verify ? { order_number, phone, code } : { order_number, phone })
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.busy.set(false))).subscribe({
        next: (result) => {
          if (verify) { this.summary.set(result ?? null); return; }
          this.requested.set(true);
          this.form.controls.order_number.disable();
          this.form.controls.phone.disable();
          this.form.controls.code.setValidators([Validators.required, Validators.pattern(/^\d{6}$/)]);
          this.form.controls.code.updateValueAndValidity();
        },
        error: () => this.error.set(true),
      });
  }
}
