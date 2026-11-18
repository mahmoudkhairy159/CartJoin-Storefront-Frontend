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
    <main class="wrap">
      <h1>{{ 'guestTracking.title' | translate }}</h1>
      @if (summary(); as order) {
        <h2>{{ order.order_number }}</h2>
        <p>{{ order.status }}</p>
        <ul>@for (parcel of order.shipments; track $index) { <li>{{ parcel.status }}</li> }</ul>
      } @else {
        <form [formGroup]="form" (ngSubmit)="submit()">
          <label>{{ 'guestTracking.order' | translate }}<input formControlName="order_number" maxlength="100" required /></label>
          <label>{{ 'guestTracking.phone' | translate }}<input type="tel" autocomplete="tel" formControlName="phone" maxlength="32" required /></label>
          @if (requested()) {
            <p role="status">{{ 'guestTracking.sent' | translate }}</p>
            <label>{{ 'guestTracking.code' | translate }}<input formControlName="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required /></label>
          }
          @if (error()) { <p role="alert">{{ 'guestTracking.error' | translate }}</p> }
          <button class="btn accent" type="submit" [disabled]="busy() || form.invalid">{{ (requested() ? 'guestTracking.show' : 'guestTracking.send') | translate }}</button>
          @if (requested()) { <button class="btn" type="button" (click)="reset()" [disabled]="busy()">{{ 'guestTracking.change' | translate }}</button> }
        </form>
      }
    </main>`,
  styles: [`:host{display:block}main{padding-block:3rem;min-height:55vh}form{display:grid;gap:1rem;max-width:28rem}label{display:grid;gap:.35rem}input{padding:.7rem;border:1px solid currentColor;border-radius:.3rem;background:transparent;color:inherit}`],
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
