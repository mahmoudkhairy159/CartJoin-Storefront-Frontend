import { Component, ChangeDetectionStrategy, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { ApiClient } from '@core/api/api-client.service';
import { GuestShoppingAccess } from '@core/api/guest-shopping-access.service';

@Component({
  selector: 'app-guest-account',
  imports: [ReactiveFormsModule, TranslatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="guest-account" aria-labelledby="guest-account-title">
      <p class="eyebrow">{{ 'guest.optional' | translate }}</p>
      <h2 id="guest-account-title">{{ 'guest.savePurchases' | translate }}</h2>
      <p>{{ 'guest.claimExplanation' | translate }}</p>
      @if (done()) {
        <p role="status">{{ 'guest.claimed' | translate }}</p>
        <a class="btn accent" routerLink="/auth/sign-in">{{ 'guest.signInPhone' | translate }}</a>
      } @else if (!sent()) {
        <button class="btn" type="button" (click)="requestCode()" [disabled]="busy()">{{ 'guest.sendCode' | translate }}</button>
      } @else {
        <form [formGroup]="form" (ngSubmit)="claim()">
          <label>{{ 'guest.code' | translate }}<input formControlName="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" /></label>
          <label>{{ 'guest.password' | translate }}<input formControlName="password" type="password" autocomplete="new-password" minlength="10" /></label>
          <p class="muted">{{ 'guest.passwordHint' | translate }}</p>
          <button class="btn accent" [disabled]="busy() || form.invalid">{{ 'guest.savePurchases' | translate }}</button>
        </form>
      }
      @if (error()) { <p role="alert">{{ error() }}</p> }
    </section>
  `,
  styles: `
    :host { display:block; margin-block:2rem; text-align:start; }
    .guest-account { padding:clamp(1rem,3vw,2rem); background:var(--paper-2); border:1px solid var(--line); border-radius:16px; max-width:620px; margin-inline:auto; }
    h2 { margin-block:.5rem; } p { line-height:1.7; }
    form { display:grid; gap:1rem; } label { display:grid; gap:.5rem; }
    input { padding:.8rem; border:1px solid var(--line); border-radius:8px; font:inherit; color:inherit; background:transparent; }
    .eyebrow { font-size:.8rem; text-transform:uppercase; letter-spacing:.08em; }
  `,
})
export class GuestAccountComponent {
  private readonly api = inject(ApiClient);
  private readonly measurement = inject(ShoppingMeasurementStore);
  private readonly access = inject(GuestShoppingAccess);
  readonly busy = signal(false);
  readonly sent = signal(false);
  readonly done = signal(false);
  readonly error = signal('');
  readonly form = new FormGroup({
    code: new FormControl('', {nonNullable:true, validators:[Validators.required, Validators.pattern(/^\d{6}$/)]}),
    password: new FormControl('', {nonNullable:true, validators:[Validators.minLength(10)]}),
  });

  requestCode(): void {
    if (this.busy()) return;
    this.busy.set(true); this.error.set('');
    this.api.post('guest/claim/request', {}).pipe(finalize(() => this.busy.set(false))).subscribe({
      next: () => this.sent.set(true), error: (error) => this.error.set(error.error?.message || 'Verification unavailable.'),
    });
  }

  claim(): void {
    if (this.form.invalid || this.busy()) return;
    const {code, password} = this.form.getRawValue();
    this.busy.set(true); this.error.set('');
    this.api.post('guest/claim', {code, password: password || undefined, password_confirmation: password || undefined}, {headers:this.measurement.headers()}).pipe(finalize(() => this.busy.set(false))).subscribe({
      next: () => { this.done.set(true); this.measurement.completeClaim(); this.access.clear(); },
      error: (error) => this.error.set(Object.values(error.error?.errors || {}).flat().join(' ') || error.error?.message || 'Verification failed.'),
    });
  }
}
