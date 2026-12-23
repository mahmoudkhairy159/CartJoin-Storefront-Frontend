import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { finalize } from 'rxjs';
import { GuestShoppingAccess } from '@core/api/guest-shopping-access.service';
import { TokenStorage } from '@core/auth/token.storage';
import { ShoppingMeasurementStore } from '@core/measurement/shopping-measurement.store';
import { GuestAccountApi } from './guest-account.api';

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
        @if (guestAccessRetained()) {
          <p>{{ 'guest.receiptsRetained' | translate }}</p>
        }
        <a class="btn" routerLink="/auth/sign-in">{{ 'guest.signInPhone' | translate }}</a>
      } @else if (!sent()) {
        <button class="btn ghost" type="button" (click)="requestCode()" [disabled]="busy()">{{ 'guest.sendCode' | translate }}</button>
      } @else {
        <form [formGroup]="form" (ngSubmit)="claim()">
          <div class="field">
            <label for="guest-claim-code">{{ 'guest.code' | translate }}</label>
            <input
              id="guest-claim-code"
              formControlName="code"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="6"
              dir="ltr"
              [attr.aria-invalid]="form.controls.code.touched && form.controls.code.invalid"
            />
          </div>
          <div class="field">
            <label for="guest-claim-password">{{ 'guest.password' | translate }}</label>
            <input
              id="guest-claim-password"
              formControlName="password"
              type="password"
              autocomplete="new-password"
              minlength="10"
              maxlength="128"
              aria-describedby="guest-claim-password-hint"
              [attr.aria-invalid]="form.controls.password.touched && form.controls.password.invalid"
            />
            <p id="guest-claim-password-hint" class="hint">{{ 'guest.passwordHint' | translate }}</p>
          </div>
          <button class="btn" [disabled]="busy() || form.invalid">{{ 'guest.savePurchases' | translate }}</button>
        </form>
        <button class="btn ghost" type="button" (click)="requestCode()" [disabled]="busy()">
          {{ 'guest.resendCode' | translate }}
        </button>
      }
      @if (error()) { <p class="app-field-error" role="alert">{{ error() }}</p> }
    </section>
  `,
  styles: `
    :host { display: block; margin-block: var(--cj-space-8); text-align: start; }
    .guest-account {
      padding: var(--cj-space-6);
      background: var(--surface);
      border: 1px solid var(--hairline);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-1);
      max-width: 620px;
      margin-inline: auto;
      display: grid;
      gap: var(--cj-space-3);
      justify-items: start;
    }
    h2 { margin: 0; font-size: var(--cj-text-xl); }
    p { margin: 0; line-height: var(--cj-leading-relaxed); color: var(--text); }
    form { display: grid; gap: var(--cj-space-4); width: 100%; }
    .eyebrow { margin: 0; }
  `,
})
export class GuestAccountComponent {
  private readonly api = inject(GuestAccountApi);
  private readonly measurement = inject(ShoppingMeasurementStore);
  private readonly access = inject(GuestShoppingAccess);
  private readonly proof = inject(TokenStorage);
  private readonly initialProof = this.proof.guestRevision();
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly invoiceId = input.required<number>();
  readonly claimed = output<boolean>();
  readonly busy = signal(false);
  readonly sent = signal(false);
  readonly done = signal(false);
  readonly guestAccessRetained = signal(false);
  readonly error = signal('');
  readonly form = new FormGroup({
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\d{6}$/)],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.minLength(10), Validators.maxLength(128)],
    }),
  });

  requestCode(): void {
    if (this.busy() || this.proof.guestRevision() !== this.initialProof) return;
    this.busy.set(true);
    this.error.set('');
    this.api.requestCode(this.invoiceId())
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => {
          this.form.controls.code.reset();
          this.sent.set(true);
        },
        error: (error) => this.error.set(error.error?.message || this.translate.instant('guest.codeUnavailable')),
      });
  }

  claim(): void {
    if (this.form.invalid || this.busy() || this.proof.guestRevision() !== this.initialProof) return;
    const { code, password } = this.form.getRawValue();
    this.busy.set(true);
    this.error.set('');
    this.api.claim(this.invoiceId(), code, password)
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.busy.set(false)))
      .subscribe({
        next: (result) => {
          if (this.proof.guestRevision() !== this.initialProof) return;
          if (result?.claimed !== true) {
            this.error.set(this.translate.instant('guest.claimFailed'));
            return;
          }
          this.guestAccessRetained.set(result.guest_access_retained === true);
          this.done.set(true);
          if (result.guest_access_retained === false) {
            this.measurement.completeClaim();
            this.access.clear();
          }
          this.claimed.emit(this.guestAccessRetained());
        },
        error: (error) => this.error.set(
          Object.values(error.error?.errors || {}).flat().join(' ')
          || error.error?.message
          || this.translate.instant('guest.claimFailed'),
        ),
      });
  }
}
