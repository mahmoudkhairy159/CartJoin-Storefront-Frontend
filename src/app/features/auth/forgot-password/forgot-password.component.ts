import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize } from 'rxjs';

import { UNKNOWN_CUSTOMER_AUTH_CAPABILITIES } from '@core/api/customer-auth-capabilities';
import { ReferenceApi } from '@core/api/reference.api';
import { AuthService } from '@core/auth/auth.service';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { ToastService } from '@core/notifications/toast.service';
import { FieldErrorComponent } from '../../commerce-common/field-error.component';
import { touchAll } from '../../commerce-common/form.utils';
import { ResetFlowStore } from '../reset-flow.store';
import { IconComponent } from '@shared/icons';

/** Step 1 of the reset flow: `POST auth/forgot-password {identity}` → six-digit code. */
@Component({
  selector: 'app-forgot-password',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslatePipe,
    FieldErrorComponent,
    IconComponent,
  ],
  templateUrl: './forgot-password.component.html',
  styleUrl: './forgot-password.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForgotPasswordComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly flow = inject(ResetFlowStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly authConfig = toSignal(inject(ReferenceApi).customerAuthConfig(), {
    initialValue: UNKNOWN_CUSTOMER_AUTH_CAPABILITIES,
  });
  readonly identityMode = computed(() => {
    const channels = this.authConfig().recoveryChannels;
    if (channels?.includes('sms')) return channels.includes('email') ? 'both' : 'phone';
    return channels?.includes('email') ? 'email' : 'unknown';
  });
  readonly deliveryUnavailable = computed(() => this.authConfig().recoveryChannels?.length === 0);

  readonly form = this.fb.group({ identity: [this.flow.identity(), [Validators.required]] });
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);

  useExistingCode(): void {
    const identity = this.form.getRawValue().identity.trim();
    if (this.submitting() || this.form.invalid || !identity) return;

    this.flow.start(identity);
    void this.router.navigate(['/auth/verify']);
  }

  submit(): void {
    if (this.submitting() || this.deliveryUnavailable()) {
      return;
    }
    if (this.form.invalid) {
      touchAll(this.form);
      return;
    }
    const identity = this.form.getRawValue().identity.trim();
    this.submitting.set(true);
    this.formError.set(null);
    this.auth
      .forgotPassword({ identity })
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.flow.start(identity);
          this.toast.show('auth.codeSent');
          void this.router.navigate(['/auth/verify']);
        },
        error: (error: unknown) => {
          const status = (error as { status?: number } | null)?.status;
          if (status === 429 || status === 503) {
            this.formError.set(status === 429 ? 'auth.tooManyAttempts' : 'auth.codeDeliveryUnavailable');
            return;
          }
          const unmapped = mapLaravelErrorsToForm(error, this.form);
          this.formError.set(unmapped[0] ?? null);
        },
      });
  }
}
