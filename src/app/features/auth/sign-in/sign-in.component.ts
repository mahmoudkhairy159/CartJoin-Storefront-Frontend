import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { finalize, map } from 'rxjs';

import { UNKNOWN_CUSTOMER_AUTH_CAPABILITIES } from '@core/api/customer-auth-capabilities';
import { ReferenceApi } from '@core/api/reference.api';
import { AuthService } from '@core/auth/auth.service';
import { mapLaravelErrorsToForm } from '@core/forms/laravel-errors';
import { ToastService } from '@core/notifications/toast.service';
import { FieldErrorComponent } from '../../commerce-common/field-error.component';
import { touchAll } from '../../commerce-common/form.utils';
import { IconComponent } from '@shared/icons';

/**
 * Identity (email or phone) and password. Honours the return URL set by the auth guard.
 */
@Component({
  selector: 'app-sign-in',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslatePipe,
    FieldErrorComponent,
    IconComponent,
  ],
  templateUrl: './sign-in.component.html',
  styleUrl: './sign-in.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignInComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly authConfig = toSignal(inject(ReferenceApi).customerAuthConfig(), {
    initialValue: UNKNOWN_CUSTOMER_AUTH_CAPABILITIES,
  });
  readonly identityMode = computed(() => {
    switch (this.authConfig().loginMode) {
      case 'phone': return 'phone';
      case 'email_or_username': return 'emailOrUsername';
      case 'email_or_username_or_phone': return 'anyIdentity';
      default: return 'unknown';
    }
  });

  readonly form = this.fb.group({
    identity: ['', [Validators.required]],
    password: ['', [Validators.required]],
  });

  readonly submitting = signal(false);
  readonly showPassword = signal(false);
  readonly formError = signal<string | null>(null);
  readonly returnUrl = toSignal(
    this.route.queryParamMap.pipe(map((params) => safeReturnUrl(params.get('returnUrl')))),
    { initialValue: '/account' },
  );

  submit(): void {
    if (this.submitting()) {
      return;
    }
    if (this.form.invalid) {
      touchAll(this.form);
      return;
    }
    this.submitting.set(true);
    this.formError.set(null);
    this.auth
      .login(this.form.getRawValue())
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.toast.show('auth.welcomeBack');
          void this.router.navigateByUrl(this.returnUrl());
        },
        error: (error: unknown) => this.handleError(error),
      });
  }

  private handleError(error: unknown): void {
    const status = (error as { status?: number } | null)?.status;
    if (status === 428) {
      this.formError.set('auth.passwordSetupRequired');
      return;
    }
    if (status === 429) {
      this.formError.set('auth.tooManyAttempts');
      return;
    }

    const unmapped = mapLaravelErrorsToForm(error, this.form);
    if (unmapped.length) {
      this.formError.set(unmapped[0] ?? null);
      return;
    }
    if (status === 422 || status === 401 || status === 403) {
      this.formError.set('auth.invalidCredentials');
    }
  }
}

/** Only same-origin paths may be used as a return target. */
function safeReturnUrl(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/auth')) {
    return '/account';
  }
  return value;
}
